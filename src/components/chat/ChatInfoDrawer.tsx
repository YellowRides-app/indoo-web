"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Gallery, Notification } from "iconsax-react";
import type { LocalChat, LocalMessage } from "@/db/indooDb";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { StarredMessagesScreen } from "@/components/chat/StarredMessagesModal";
import { ContactProfile } from "@/components/chat/info/ContactProfile";
import { GroupMembersScreen, GroupProfile, GroupAvatar } from "@/components/chat/info/GroupProfile";
import { GroupEditScreen } from "@/components/chat/info/GroupEditScreen";
import { ChatMediaScreen } from "@/components/chat/info/ChatMediaScreen";
import { ChatThemeScreen } from "@/components/chat/info/ChatThemeScreen";
import { ClearChatDialog, MuteSheet } from "@/components/chat/info/infoActions";
import { DESTRUCTIVE, InfoScreen, SectionCard, SectionItem } from "@/components/chat/info/InfoUi";
import { DpViewerModal } from "@/components/common/DpViewerModal";
import type { InfoRoute } from "@/components/chat/info/routes";

/**
 * Contact info (contact_profile_screen.dart) / Group info
 * (group_profile_screen.dart) with their pushed sub-screens. Full screen like
 * a pushed route below 600px; a right-hand panel from 600px.
 */
export function ChatInfoDrawer({
  chat,
  open,
  onClose,
  onOpenSearch,
  onShowInChat,
  onForward,
  initialRoute,
}: {
  chat: LocalChat;
  open: boolean;
  onClose: () => void;
  /** Contact profile's Search pops back with 'open_search' (in-chat search). */
  onOpenSearch?: () => void;
  /** Media viewer "Show in chat": close info and jump to the message. */
  onShowInChat?: (messageId: string) => void;
  onForward?: (message: LocalMessage) => void;
  /** Open straight on a sub-screen (chat ⋮ → Media, links and docs / Chat theme). */
  initialRoute?: InfoRoute | null;
}) {
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const [stack, setStack] = useState<InfoRoute[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    setStack(open && initialRoute ? [initialRoute] : []);
  }, [open, initialRoute]);
  useEffect(() => setStack([]), [chat.id]);

  const push = useCallback((r: InfoRoute) => setStack((s) => [...s, r]), []);
  const pop = useCallback(() => setStack((s) => s.slice(0, -1)), []);

  // Esc = back (unless a dialog / sheet on top handles it).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"][data-state="open"], [role="menu"]')) return;
      e.preventDefault();
      if (stack.length) pop();
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, stack.length, pop, onClose]);

  const onLeft = () => {
    onClose();
    setActiveChatId(null);
  };

  const top = stack[stack.length - 1];

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="info-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 hidden bg-black/45 min-[600px]:block"
          />
          <motion.aside
            key="info-panel"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className="fixed right-0 top-0 z-50 flex h-dvh w-full flex-col overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-[var(--shadow-modal)] min-[600px]:w-[min(420px,88vw)] min-[600px]:border-l min-[600px]:border-[var(--appbar-border)]"
          >
            {/* The root stays mounted under pushed screens (keeps its scroll and state). */}
            <div className={top ? "hidden" : "flex h-full min-h-0 flex-col"}>
              {chat.kind === "group" ? (
                <GroupProfile chat={chat} version={version} onClose={onClose} onOpenSearch={onOpenSearch} push={push} onLeft={onLeft} />
              ) : chat.kind === "channel" ? (
                <ChannelInfo chat={chat} onClose={onClose} push={push} />
              ) : (
                <ContactProfile chat={chat} onClose={onClose} onOpenSearch={onOpenSearch} push={push} />
              )}
            </div>
            {top && (
              <motion.div
                key={`${top.name}-${stack.length}`}
                initial={{ x: 40, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                transition={{ duration: 0.18 }}
                className="flex h-full min-h-0 flex-col"
              >
                {top.name === "media" && (
                  <ChatMediaScreen
                    chatId={chat.id}
                    onBack={pop}
                    onShowInChat={
                      onShowInChat
                        ? (id) => {
                            onClose();
                            onShowInChat(id);
                          }
                        : undefined
                    }
                    onForward={onForward}
                  />
                )}
                {top.name === "starred" && <StarredMessagesScreen chatId={chat.id} onBack={pop} />}
                {top.name === "theme" && <ChatThemeScreen chatId={chat.id} onBack={pop} />}
                {top.name === "members" && (
                  <GroupMembersScreen groupId={chat.id} search={top.search} version={version} onBack={pop} />
                )}
                {top.name === "edit" && (
                  <GroupEditScreen chat={chat} onBack={pop} onSaved={() => setVersion((v) => v + 1)} />
                )}
              </motion.div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

/** Channels have no phone info screen of their own; header + the shared rows. */
function ChannelInfo({ chat, onClose, push }: { chat: LocalChat; onClose: () => void; push: (r: InfoRoute) => void }) {
  const t = useT();
  const [sheet, setSheet] = useState<"mute" | "clear" | null>(null);
  const [dpOpen, setDpOpen] = useState(false);
  return (
    <InfoScreen title={t("web_channel_info_title", undefined, "Channel Info")} onBack={onClose}>
      <div className="flex flex-col items-center px-4 pb-4 pt-2 text-center">
        <button
          type="button"
          aria-label={chat.title}
          onClick={() => chat.avatarUrl && setDpOpen(true)}
          className="indoo-pressable cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <GroupAvatar url={chat.avatarUrl || ""} size={104} />
        </button>
        <h3 className="mt-5 px-6 text-[20px] font-bold">{chat.title}</h3>
        {chat.subtitle && <p className="mt-2 text-[13px] text-[var(--text-secondary)]">{chat.subtitle}</p>}
      </div>
      <SectionCard>
        <SectionItem icon={<Gallery size={20} color="currentColor" />} title={t("group_media_links_docs")} onClick={() => push({ name: "media" })} />
        <SectionItem
          icon={<Notification size={20} color="currentColor" />}
          title={t("profile_notifications")}
          trailingText={chat.isMuted ? t("mute_state_on") : null}
          isLast
          onClick={() => setSheet("mute")}
        />
      </SectionCard>
      <SectionCard>
        <SectionItem title={t("chat_action_clear")} color={DESTRUCTIVE} isLast onClick={() => setSheet("clear")} />
      </SectionCard>
      <MuteSheet chat={chat} open={sheet === "mute"} onClose={() => setSheet(null)} />
      <ClearChatDialog chatId={chat.id} open={sheet === "clear"} onClose={() => setSheet(null)} />
      <DpViewerModal
        open={dpOpen}
        onClose={() => setDpOpen(false)}
        name={chat.title}
        src={chat.avatarUrl || null}
      />
    </InfoScreen>
  );
}
