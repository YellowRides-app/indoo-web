"use client";

import { More } from "iconsax-react";

import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tooltip from "@radix-ui/react-tooltip";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  BadgeCheck,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  Clock,
  FolderPlus,
  Info,
  Lock,
  MoreVertical,
  Pin,
  Plus,
  Radio,
  Search,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { indooDb, type LocalChat, type LocalMessage } from "@/db/indooDb";
import { ConfirmDialog, PromptDialog } from "@/components/common/Dialogs";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore, type ChatFilterTab } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { decodeRichPayload } from "@/services/messageCodec";
import { Avatar } from "@/components/common/Avatar";
import { QuickCameraModal } from "@/components/chat/QuickCameraModal";
import { OfficialAvatar, OfficialBadge } from "@/components/official/OfficialChat";
import { OFFICIAL_ACCOUNT_ID, officialService, officialUnread, useOfficialFeed } from "@/services/officialService";
import { cn, formatChatTimestamp } from "@/lib/utils";
import { useT } from "@/lib/i18n";
import { waitingPlaceholder } from "@/services/signal/signalService";

const FILTER_PILLS: Array<{ id: ChatFilterTab; labelKey: string }> = [
  { id: "all", labelKey: "chat_filter_all" },
  { id: "unread", labelKey: "chat_filter_unread" },
  { id: "favourites", labelKey: "chat_filter_favourites" },
  { id: "groups", labelKey: "chat_filter_groups" },
];

export function ChatSidebar() {
  const t = useT();
  const user = useAuthStore((s) => s.user);
  const activeChatId = useChatStore((s) => s.activeChatId);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const filterTab = useChatStore((s) => s.filterTab);
  const setFilterTab = useChatStore((s) => s.setFilterTab);
  const searchQuery = useChatStore((s) => s.searchQuery);
  const setSearchQuery = useChatStore((s) => s.setSearchQuery);
  const onlineUsers = useChatStore((s) => s.onlineUsers);
  const typingUsers = useChatStore((s) => s.typingUsers);
  const setNewChatModalOpen = useChatStore((s) => s.setNewChatModalOpen);
  const openNewGroup = useChatStore((s) => s.openNewGroup);
  const showToast = useChatStore((s) => s.showToast);
  const customLists = useChatStore((s) => s.customLists);
  const activeCustomListId = useChatStore((s) => s.activeCustomListId);
  const setActiveCustomListId = useChatStore((s) => s.setActiveCustomListId);
  const createCustomList = useChatStore((s) => s.createCustomList);
  const deleteCustomList = useChatStore((s) => s.deleteCustomList);
  const lockedChatIds = useChatStore((s) => s.lockedChatIds);

  const [showArchived, setShowArchived] = useState(false);
  const [searchShown, setSearchShown] = useState(false);
  const setActiveNavTab = useChatStore((s) => s.setActiveNavTab);
  const officialMessages = useOfficialFeed((st) => st.messages);
  const officialUnreadCount = useOfficialFeed(officialUnread);
  useEffect(() => {
    void officialService.refresh();
  }, []);
  const showOfficialRow =
    !showArchived && !activeCustomListId && filterTab === "all" && !searchQuery && officialMessages.length > 0;
  const [newListPromptOpen, setNewListPromptOpen] = useState(false);
  const [deleteListTarget, setDeleteListTarget] = useState<{ id: string; name: string } | null>(null);
  // Add-to-list sheet (group_info_actions.dart _ListPickerSheet): picked list names + new names.
  const [listSel, setListSel] = useState<Set<string>>(new Set());
  const [listNames, setListNames] = useState<string[]>([]);
  const [newListName, setNewListName] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<LocalChat | null>(null);
  const [listPickerChat, setListPickerChat] = useState<LocalChat | null>(null);
  const [contextMenuChatId, setContextMenuChatId] = useState<string | null>(null);
  const [quickCameraOpen, setQuickCameraOpen] = useState(false);

  const allChats = useLiveQuery(() => indooDb.chats.toArray(), [], []);

  useEffect(() => {
    if (!showArchived) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useChatStore.getState().activeChatId) setShowArchived(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showArchived]);

  const openListPicker = (chat: LocalChat) => {
    setListNames(customLists.map((l) => l.name));
    setListSel(new Set(customLists.filter((l) => l.chatIds.includes(chat.id)).map((l) => l.name)));
    setNewListName("");
    setListPickerChat(chat);
  };

  const addPickerName = () => {
    const name = newListName.trim();
    if (!name) return;
    setListNames((n) => (n.includes(name) ? n : [...n, name]));
    setListSel((sel) => new Set(sel).add(name));
    setNewListName("");
  };

  // setListsFor: put the chat in exactly the picked lists (creating new ones).
  const saveListPicker = () => {
    const chat = listPickerChat;
    if (!chat) return;
    const st = useChatStore.getState();
    for (const name of listSel) {
      if (!st.customLists.some((l) => l.name === name)) st.createCustomList(name);
    }
    for (const list of useChatStore.getState().customLists) {
      const want = listSel.has(list.name);
      if (want !== list.chatIds.includes(chat.id)) st.toggleChatInCustomList(list.id, chat.id);
    }
    setListPickerChat(null);
    showToast(t("lists_saved"));
  };

  const archivedCount = useMemo(
    () => (allChats ?? []).filter((c) => c.isArchived).length,
    [allChats]
  );

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const activeList = activeCustomListId
      ? customLists.find((l) => l.id === activeCustomListId) ?? null
      : null;

    return (allChats ?? [])
      .filter((c) => (showArchived ? c.isArchived : !c.isArchived))
      .filter((c) => (q ? true : !lockedChatIds.includes(c.id)))
      .filter((c) => {
        if (activeList) return activeList.chatIds.includes(c.id);
        if (filterTab === "unread") return c.unreadCount > 0;
        if (filterTab === "favourites") return Boolean(c.isFavourite);
        if (filterTab === "groups") return c.kind === "group";
        return true;
      })
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          c.lastMessagePreview.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (Boolean(a.isOfficial) !== Boolean(b.isOfficial)) return a.isOfficial ? -1 : 1;
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return b.lastMessageAt - a.lastMessageAt;
      });
  }, [allChats, showArchived, filterTab, activeCustomListId, customLists, lockedChatIds, searchQuery]);

  const handleSelectChat = async (chat: LocalChat) => {
    setActiveChatId(chat.id);
    if (chat.unreadCount > 0) {
      await chatService.markConversationRead(chat.id);
    }
  };

  return (
    <aside className="flex h-full w-full flex-col border-r border-[var(--appbar-border)] bg-[var(--chatlist-bg)] select-none">
      {/* Archived chats screen (archived_chats_screen.dart) */}
      {showArchived && (
        <div className="flex h-[56px] shrink-0 items-center gap-2 border-b border-[var(--appbar-border)] bg-[var(--appbar-bg)] px-2">
          <button
            type="button"
            onClick={() => setShowArchived(false)}
            aria-label={t("common_back", undefined, "Back")}
            className="indoo-pressable flex h-10 w-10 items-center justify-center rounded-full text-[var(--appbar-icons)] hover:bg-[var(--chatlist-active)]"
          >
            <ArrowLeft className="h-5 w-5 rtl:rotate-180" />
          </button>
          <h1 className="truncate text-[17px] font-semibold text-[var(--appbar-text)]">{t("chat_list_archived_chats")}</h1>
        </div>
      )}
      {showArchived && archivedCount > 0 && (
        <div className="mx-4 my-2 flex items-center gap-2 rounded-[10px] bg-[var(--bg-secondary)] px-3 py-2">
          <Info className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
          <p className="text-[12px] text-[var(--text-secondary)]">{t("chat_list_these_chats_stay_archived_when")}</p>
        </div>
      )}

      {/* Top App Bar matching APK ("•••" left, Camera + "+" right, "Conversations" below) */}
      {!showArchived && (<>
      <div className="shrink-0 bg-[var(--appbar-bg)] px-4 pt-2.5 pb-1">
        <div className="flex h-[44px] items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  title={t("web_menu", undefined, "Menu")}
                  className="indoo-pressable flex h-[36px] w-[36px] items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[var(--appbar-icons)] hover:bg-[var(--chatlist-active)]"
                >
                  <More size={18} color="var(--appbar-icons)" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                {/* Same four entries as the phone (chat_list_screen.dart NativeMenuButton). */}
                <DropdownMenu.Content
                  align="start"
                  sideOffset={6}
                  className="z-50 min-w-[230px] rounded-[12px] bg-[var(--bg-secondary)] py-1.5 shadow-[var(--shadow-modal)]"
                >
                  <DropdownMenu.Item onSelect={() => setNewChatModalOpen(true)} className="flex cursor-pointer items-center rounded-[10px] px-5 py-3.5 text-[16px] font-medium text-[var(--text-primary)] outline-none hover:bg-[var(--chatlist-active)] focus:bg-[var(--chatlist-active)]">
                    {t("chat_list_new_chat")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => openNewGroup()} className="flex cursor-pointer items-center rounded-[10px] px-5 py-3.5 text-[16px] font-medium text-[var(--text-primary)] outline-none hover:bg-[var(--chatlist-active)] focus:bg-[var(--chatlist-active)]">
                    {t("chat_list_new_group")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setShowArchived(true)} className="flex cursor-pointer items-center rounded-[10px] px-5 py-3.5 text-[16px] font-medium text-[var(--text-primary)] outline-none hover:bg-[var(--chatlist-active)] focus:bg-[var(--chatlist-active)]">
                    {t("chat_list_archived_chats")}
                  </DropdownMenu.Item>
                  <DropdownMenu.Item onSelect={() => setActiveNavTab("settings")} className="flex cursor-pointer items-center rounded-[10px] px-5 py-3.5 text-[16px] font-medium text-[var(--text-primary)] outline-none hover:bg-[var(--chatlist-active)] focus:bg-[var(--chatlist-active)]">
                    {t("chat_list_account")}
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>

          </div>

          <div className="flex items-center gap-2">
            {/* Camera icon on the left of "+" (opens Take photo / Record video) */}
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  onClick={() => setQuickCameraOpen(true)}
                  aria-label={t("calls_control_camera")}
                  className="indoo-pressable flex h-[36px] w-[36px] items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
                >
                  <Camera className="h-[18px] w-[18px]" />
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
                >
                  {`${t("chat_take_photo")} / ${t("chat_record_video")}`}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>

            {/* Primary "+" circular button on the right (opens Select contact) */}
            <Tooltip.Root>
              <Tooltip.Trigger asChild>
                <button
                  type="button"
                  onClick={() => setNewChatModalOpen(true)}
                  aria-label={t("contacts_title")}
                  className="indoo-pressable flex h-[36px] w-[36px] items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)] shadow-xs hover:opacity-95"
                >
                  <Plus className="h-[20px] w-[20px] stroke-[2.25]" />
                </button>
              </Tooltip.Trigger>
              <Tooltip.Portal>
                <Tooltip.Content
                  sideOffset={6}
                  className="z-50 rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
                >
                  {t("contacts_title")}
                </Tooltip.Content>
              </Tooltip.Portal>
            </Tooltip.Root>
          </div>
        </div>

        <div className="mt-1 pb-1">
          <h1 className="truncate text-[28px] font-bold tracking-tight text-[var(--appbar-text)]">
            {t("chat_list_title")}
          </h1>
        </div>
      </div>

      {/* Search: like the phone, revealed by pulling the list down (wheel up at the top). */}
      {(searchShown || searchQuery) && (
        <div className="px-4 pb-1 pt-1">
          <div className="flex h-[44px] items-center gap-2.5 rounded-[24px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-4 transition focus-within:border-2 focus-within:border-[var(--primary)]">
            <Search className="h-4 w-4 shrink-0 text-[var(--input-placeholder)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("chat_list_search_hint")}
              autoFocus
              className="w-full bg-transparent text-[15px] text-[var(--text-primary)] placeholder:text-[var(--input-placeholder)] outline-none"
            />
            {searchQuery && (
              <button aria-label={t("web_a11y_clear_search", undefined, "Clear search")}
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter chips (chat_filter_chips.dart): All, Unread, Favourites, Groups, then your lists. */}
      <div className="flex h-[44px] shrink-0 items-center gap-2 overflow-x-auto no-scrollbar px-4 py-1">
        {FILTER_PILLS.map((pill) => {
          const active = !activeCustomListId && filterTab === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => {
                setActiveCustomListId(null);
                setFilterTab(pill.id);
              }}
              className={cn(
                "indoo-pressable h-[36px] shrink-0 rounded-[18px] px-3.5 text-[14px] transition-colors",
                active ? "bg-[color-mix(in_srgb,var(--primary)_18%,transparent)] font-semibold text-[var(--primary)]" : "bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] font-medium text-[var(--text-secondary)]"
              )}
            >
              {t(pill.labelKey)}
            </button>
          );
        })}
        {customLists.map((list) => {
          const active = activeCustomListId === list.id;
          return (
            <button
              key={list.id}
              type="button"
              onClick={() => setActiveCustomListId(active ? null : list.id)}
              onContextMenu={(e) => {
                // Phone: long-press a list chip to delete it.
                e.preventDefault();
                setDeleteListTarget({ id: list.id, name: list.name });
              }}
              title={t("chat_list_delete_title", { name: list.name })}
              className={cn(
                "indoo-pressable h-[36px] shrink-0 rounded-[18px] px-3.5 text-[14px] transition-colors",
                active ? "bg-[color-mix(in_srgb,var(--primary)_18%,transparent)] font-semibold text-[var(--primary)]" : "bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] font-medium text-[var(--text-secondary)]"
              )}
            >
              {list.name}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setNewListPromptOpen(true)}
          aria-label={t("lists_new_hint")}
          title={t("lists_new_hint")}
          className="indoo-pressable flex h-[36px] w-[36px] shrink-0 items-center justify-center rounded-[18px] bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] text-[var(--text-secondary)]"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      </>)}

      {/* Archived row toggle */}
      {!showArchived && archivedCount > 0 && !searchQuery && (
        <button
          type="button"
          onClick={() => setShowArchived(true)}
          className="indoo-pressable flex shrink-0 items-center gap-4 border-b border-[color-mix(in_srgb,var(--chatlist-divider)_40%,transparent)] px-4 py-3 text-start hover:bg-[var(--chatlist-active)]"
        >
          <Archive className="h-[22px] w-[22px] text-[var(--primary)]" />
          <span className="flex-1 text-[16px] font-semibold text-[var(--text-primary)]">{t("chat_list_archived")}</span>
          <span className="rounded-[10px] bg-[color-mix(in_srgb,var(--primary)_12%,transparent)] px-2 py-0.5 text-[12px] font-bold text-[var(--primary)]">
            {t("chat_list_count", { count: archivedCount })}
          </span>
        </button>
      )}

      {/* Chat List */}
      <div
        className="flex-1 overflow-y-auto"
        onWheel={(e) => {
          if (e.deltaY < -20 && e.currentTarget.scrollTop <= 0) setSearchShown(true);
          else if (e.deltaY > 20 && !searchQuery && e.currentTarget.scrollTop > 60) setSearchShown(false);
        }}
        onTouchStart={(e) => {
          (e.currentTarget as HTMLDivElement).dataset.pullY = String(e.touches[0].clientY);
        }}
        onTouchMove={(e) => {
          const start = Number((e.currentTarget as HTMLDivElement).dataset.pullY || 0);
          if (e.currentTarget.scrollTop <= 0 && e.touches[0].clientY - start > 50) setSearchShown(true);
        }}
      >
        {/* Official IndooChat account, pinned on top of "All" (chat_list_screen.dart). */}
        {showOfficialRow && (() => {
          const latest = officialMessages[officialMessages.length - 1];
          const isSelected = activeChatId === OFFICIAL_ACCOUNT_ID;
          return (
            <div
              key="official-indoochat"
              onClick={() => setActiveChatId(OFFICIAL_ACCOUNT_ID)}
              className={cn(
                "indoo-pressable flex h-[72px] cursor-pointer items-center gap-3 px-4 transition-colors",
                isSelected ? "bg-[var(--chatlist-active)]" : "bg-[var(--chatlist-item-bg)] hover:bg-[var(--chatlist-active)]"
              )}
            >
              <OfficialAvatar size={48} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)]" />
                    <span className="truncate text-[16px] font-semibold text-[var(--text-primary)]">IndooChat</span>
                    <OfficialBadge size={16} />
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-[12px]",
                      officialUnreadCount > 0 ? "font-semibold text-[var(--unread-bg)]" : "text-[var(--text-timestamp)]"
                    )}
                  >
                    {formatChatTimestamp(latest.createdAt)}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center justify-between gap-2">
                  <p className="truncate text-[14px] text-[var(--text-secondary)]">{latest.title || latest.body}</p>
                  {officialUnreadCount > 0 && (
                    <span className="flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[var(--unread-bg)] px-1.5 text-[11px] font-semibold text-[var(--unread-text)]">
                      {officialUnreadCount > 99 ? "99+" : officialUnreadCount}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
        {filteredChats.length === 0 && showArchived && !searchQuery ? (
          <div className="flex flex-col items-center justify-center px-8 py-16 text-center">
            <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[var(--bg-secondary)]">
              <Archive className="h-9 w-9 text-[var(--text-secondary)]" />
            </span>
            <p className="mt-4 text-[16px] font-bold text-[var(--text-primary)]">{t("chat_list_no_archived_chats")}</p>
            <p className="mt-2 text-[13px] text-[var(--text-secondary)]">{t("chat_list_chats_you_archive_will_be")}</p>
          </div>
        ) : filteredChats.length === 0 && showOfficialRow ? null : filteredChats.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <p className="text-[15px] font-semibold text-[var(--text-primary)]">
              {searchQuery ? t("chat_no_chats_found") : t("chat_list_empty_conversations")}
            </p>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              {t("web_chat_list_empty_hint", undefined, "Start a direct message, group, or follow a channel.")}
            </p>
            <button
              type="button"
              onClick={() => setNewChatModalOpen(true)}
              className="indoo-pressable mt-4 h-[42px] rounded-[24px] bg-[var(--primary)] px-5 text-[14px] font-semibold text-[var(--on-primary)]"
            >
              {t("web_start_chat", undefined, "Start Chat")}
            </button>
          </div>
        ) : (
          filteredChats.map((chat) => {
            const isSelected = activeChatId === chat.id;
            const isPeerOnline = chat.peerUserId ? onlineUsers[chat.peerUserId] : false;
            const typingMap = typingUsers[chat.id];
            const isTyping = typingMap && Object.keys(typingMap).length > 0;

            return (
              <div
                key={chat.id}
                onClick={() => handleSelectChat(chat)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenuChatId(chat.id);
                }}
                className={cn(
                  "indoo-pressable group relative flex h-[72px] cursor-pointer items-center gap-3 px-4 transition-colors",
                  isSelected
                    ? "bg-[var(--chatlist-active)]"
                    : "bg-[var(--chatlist-item-bg)] hover:bg-[var(--chatlist-active)]"
                )}
              >
                <Avatar
                  name={chat.title}
                  src={chat.avatarUrl}
                  size="md"
                  isOnline={isPeerOnline}
                  isGroup={chat.kind !== "direct"}
                  ringColor={isSelected ? "var(--chatlist-active)" : "var(--chatlist-item-bg)"}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {chat.kind === "group" && (
                        <Users className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                      )}
                      {chat.kind === "channel" && (
                        <Radio className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                      )}
                      <span className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                        {chat.title}
                      </span>
                      {chat.isOfficial && (
                        <BadgeCheck className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                      )}
                      {lockedChatIds.includes(chat.id) && (
                        <Lock className="h-3 w-3 shrink-0 text-[var(--text-tertiary)]" />
                      )}
                    </div>

                    <span
                      className={cn(
                        "shrink-0 text-[12px]",
                        chat.unreadCount > 0
                          ? "font-semibold text-[var(--unread-bg)]"
                          : "text-[var(--text-timestamp)]"
                      )}
                    >
                      {formatChatTimestamp(chat.lastMessageAt)}
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <ChatRowPreview chat={chat} isTyping={Boolean(isTyping)} selfId={user?.userId} />

                    <div className="flex shrink-0 items-center gap-1.5">
                      {chat.isMuted && <BellOff className="h-4 w-4 text-[var(--text-tertiary)]" />}
                      {chat.isPinned && <Pin className="h-4 w-4 text-[var(--text-tertiary)]" />}
                      {chat.unreadCount > 0 && (
                        <span className="flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-[var(--unread-bg)] px-1.5 text-[11px] font-semibold text-[var(--unread-text)]">
                          {chat.unreadCount > 99 ? "99+" : chat.unreadCount}
                        </span>
                      )}

                      {/* Quick row actions (hover button + right-click context menu) */}
                      <DropdownMenu.Root
                        open={contextMenuChatId === chat.id ? true : undefined}
                        onOpenChange={(o) => {
                          if (!o && contextMenuChatId === chat.id) setContextMenuChatId(null);
                        }}
                      >
                        <DropdownMenu.Trigger asChild>
                          <button aria-label={t("web_a11y_more_options", undefined, "More options")}
                            type="button"
                            onClick={(e) => e.stopPropagation()}
                            // Kept in the layout (opacity, not display:none) so a right-click menu
                            // anchors to this row instead of the page's top-left corner.
                            className="flex h-7 w-7 pointer-coarse:-m-1 pointer-coarse:h-9 pointer-coarse:w-9 items-center justify-center rounded-full text-[var(--text-tertiary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)] sm:pointer-fine:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 data-[state=open]:opacity-100"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </DropdownMenu.Trigger>
                        <DropdownMenu.Portal>
                          <DropdownMenu.Content
                            align="end"
                            onClick={(e) => e.stopPropagation()}
                            className="z-50 min-w-[188px] rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-1.5 text-[13px] text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
                          >
                            <DropdownMenu.Item
                              onSelect={() =>
                                chatService.updateChatSettings(chat.id, { pin: !chat.isPinned })
                              }
                              className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 outline-none hover:bg-[var(--chatlist-active)]"
                            >
                              <Pin className="h-3.5 w-3.5" />
                              {chat.isPinned ? t("chat_action_unpin") : t("chat_action_pin")}
                            </DropdownMenu.Item>
                            {chat.unreadCount > 0 && (
                              <DropdownMenu.Item
                                onSelect={() => chatService.markConversationRead(chat.id)}
                                className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 outline-none hover:bg-[var(--chatlist-active)]"
                              >
                                <CheckCheck className="h-3.5 w-3.5 text-[var(--primary)]" />
                                {t("web_mark_read", undefined, "Mark read")}
                              </DropdownMenu.Item>
                            )}
                            {chat.isMuted ? (
                              <DropdownMenu.Item
                                onSelect={() => chatService.updateChatSettings(chat.id, { mute: false })}
                                className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 outline-none hover:bg-[var(--chatlist-active)]"
                              >
                                <BellOff className="h-3.5 w-3.5" />
                                {t("mute_unmute")}
                              </DropdownMenu.Item>
                            ) : (
                              <DropdownMenu.Sub>
                                <DropdownMenu.SubTrigger className="flex cursor-pointer items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 outline-none hover:bg-[var(--chatlist-active)]">
                                  <span className="flex items-center gap-2">
                                    <BellOff className="h-3.5 w-3.5" />
                                    {t("chat_action_mute")}
                                  </span>
                                  <span>›</span>
                                </DropdownMenu.SubTrigger>
                                <DropdownMenu.Portal>
                                  <DropdownMenu.SubContent className="z-50 min-w-[140px] rounded-[14px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-1 text-[13px] shadow-[var(--shadow-modal)]">
                                    <DropdownMenu.Item
                                      onSelect={() =>
                                        chatService.updateChatSettings(chat.id, { mute: true, muteDurationSeconds: 8 * 3600 })
                                      }
                                      className="cursor-pointer rounded-[8px] px-2.5 py-1.5 outline-none hover:bg-[var(--chatlist-active)]"
                                    >
                                      {t("mute_8_hours")}
                                    </DropdownMenu.Item>
                                    <DropdownMenu.Item
                                      onSelect={() =>
                                        chatService.updateChatSettings(chat.id, { mute: true, muteDurationSeconds: 7 * 86400 })
                                      }
                                      className="cursor-pointer rounded-[8px] px-2.5 py-1.5 outline-none hover:bg-[var(--chatlist-active)]"
                                    >
                                      {t("mute_1_week")}
                                    </DropdownMenu.Item>
                                    <DropdownMenu.Item
                                      onSelect={() =>
                                        chatService.updateChatSettings(chat.id, { mute: true })
                                      }
                                      className="cursor-pointer rounded-[8px] px-2.5 py-1.5 outline-none hover:bg-[var(--chatlist-active)]"
                                    >
                                      {t("mute_always")}
                                    </DropdownMenu.Item>
                                  </DropdownMenu.SubContent>
                                </DropdownMenu.Portal>
                              </DropdownMenu.Sub>
                            )}
                            <DropdownMenu.Item
                              onSelect={() =>
                                chatService.toggleFavourite(chat.id, !chat.isFavourite)
                              }
                              className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 outline-none hover:bg-[var(--chatlist-active)]"
                            >
                              <Star className={cn("h-3.5 w-3.5", chat.isFavourite && "fill-amber-400 text-amber-400")} />
                              {chat.isFavourite ? t("fav_remove_row") : t("group_add_to_favourites")}
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              onSelect={() => openListPicker(chat)}
                              className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 outline-none hover:bg-[var(--chatlist-active)]"
                            >
                              <FolderPlus className="h-3.5 w-3.5" />
                              {t("chat_action_add_to_list")}
                            </DropdownMenu.Item>
                            <DropdownMenu.Item
                              onSelect={() =>
                                chatService.updateChatSettings(chat.id, { archive: !chat.isArchived })
                              }
                              className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 outline-none hover:bg-[var(--chatlist-active)]"
                            >
                              <Archive className="h-3.5 w-3.5" />
                              {chat.isArchived ? t("chat_action_unarchive") : t("chat_action_archive")}
                            </DropdownMenu.Item>
                            <DropdownMenu.Separator className="my-1 h-[0.5px] bg-[var(--appbar-border)]" />
                            <DropdownMenu.Item
                              onSelect={() => setDeleteTarget(chat)}
                              className="flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-2 text-[var(--error)] outline-none hover:bg-[#FF3B30]/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {t("groups_delete_chat")}
                            </DropdownMenu.Item>
                          </DropdownMenu.Content>
                        </DropdownMenu.Portal>
                      </DropdownMenu.Root>
                    </div>
                  </div>
                </div>

                {/* Inset hairline divider aligned past avatar (16 + 48 + 12 = 76px) */}
                <span className="pointer-events-none absolute bottom-0 left-[76px] right-0 h-[0.5px] bg-[var(--chatlist-divider)]" />
              </div>
            );
          })
        )}
      </div>

      {/* New list ("+" chip) */}
      <PromptDialog
        open={newListPromptOpen}
        title={t("chat_action_add_to_list")}
        placeholder={t("lists_new_hint")}
        okLabel={t("lists_done")}
        maxLength={40}
        onCancel={() => setNewListPromptOpen(false)}
        onSubmit={(name) => {
          setNewListPromptOpen(false);
          if (name.trim() && !customLists.some((l) => l.name === name.trim())) createCustomList(name);
        }}
      />

      {/* Delete a list (right-click its chip; phone: long-press) */}
      <ConfirmDialog
        open={deleteListTarget !== null}
        title={t("chat_list_delete_title", { name: deleteListTarget?.name ?? "" })}
        confirmLabel={t("chat_list_delete")}
        destructive
        onCancel={() => setDeleteListTarget(null)}
        onConfirm={() => {
          if (deleteListTarget) deleteCustomList(deleteListTarget.id);
          setDeleteListTarget(null);
        }}
      />

      {/* Add to list sheet (_ListPickerSheet) */}
      <Dialog.Root open={Boolean(listPickerChat)} onOpenChange={(o) => !o && setListPickerChat(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[80vh] w-[90vw] max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)]">
            <div className="flex items-center justify-between gap-3">
              <Dialog.Title className="text-[17px] font-semibold">{t("chat_action_add_to_list")}</Dialog.Title>
              <button
                type="button"
                onClick={saveListPicker}
                className="rounded-[18px] bg-[var(--primary)] px-4 py-2 text-[13px] font-semibold text-[var(--on-primary)]"
              >
                {t("lists_done")}
              </button>
            </div>
            <div className="mt-3 flex items-center gap-2 rounded-[14px] border border-[var(--appbar-border)] bg-[var(--input-field-bg)] px-3">
              <input
                type="text"
                value={newListName}
                autoFocus
                maxLength={40}
                onChange={(e) => setNewListName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addPickerName();
                  }
                }}
                placeholder={t("lists_new_hint")}
                className="h-[44px] min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-[var(--input-placeholder)]"
              />
              <button type="button" onClick={addPickerName} aria-label={t("lists_new_hint")} className="text-[var(--primary)]">
                <Plus className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-2 min-h-0 flex-1 overflow-y-auto">
              {listNames.map((name) => {
                const checked = listSel.has(name);
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() =>
                      setListSel((sel) => {
                        const next = new Set(sel);
                        if (checked) next.delete(name);
                        else next.add(name);
                        return next;
                      })
                    }
                    className="flex w-full items-center justify-between rounded-[12px] px-2 py-3 text-start text-[15px] hover:bg-[var(--chatlist-active)]"
                  >
                    <span className="truncate">{name}</span>
                    <span
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] border",
                        checked ? "border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]" : "border-[var(--appbar-border)]"
                      )}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Delete Chat Confirm Dialog (§6 exact copy) */}
      <Dialog.Root open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[90vw] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-[24px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] shadow-[var(--shadow-modal)]">
            <Dialog.Title className="text-[16px] font-semibold">{t("chat_list_delete_chat")}</Dialog.Title>
            <p className="mt-2 text-[14px] text-[var(--text-secondary)]">
              {t("chat_list_delete_the_chat_with_title", { title: deleteTarget?.title ?? "" })}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="rounded-[18px] px-4 py-2 text-[13px] text-[var(--text-secondary)]"
              >
                {t("common_cancel")}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!deleteTarget) return;
                  const id = deleteTarget.id;
                  setDeleteTarget(null);
                  if (activeChatId === id) setActiveChatId(null);
                  await chatService.deleteChat(id);
                }}
                className="rounded-[18px] bg-[var(--error-fill)] px-4 py-2 text-[13px] font-semibold text-white"
              >
                {t("chat_list_delete")}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Camera Bottom Sheet & Live Capture ("Take photo" / "Record video") */}
      <QuickCameraModal open={quickCameraOpen} onOpenChange={setQuickCameraOpen} />
    </aside>
  );
}

const PREVIEW_KEYS: Partial<Record<string, string>> = {
  image: "chat_preview_photo",
  video: "chat_preview_video",
  voice_note: "chat_preview_voice",
  gif: "chat_gif",
  document: "chat_document",
  contact: "chat_contact",
  location: "chat_location",
  live_location: "chat_location",
};

/** chat_list_item.dart _previewText: ticks + "You: …" / "Photo" / "Poll · 3 options" / "typing…". */
function ChatRowPreview({ chat, isTyping, selfId }: { chat: LocalChat; isTyping: boolean; selfId?: string | null }) {
  const t = useT();
  const last = useLiveQuery<LocalMessage | undefined>(
    () =>
      indooDb.messages
        .where("[conversationId+createdAt]")
        .between([chat.id, -Infinity], [chat.id, Infinity])
        .reverse()
        .filter((m) => !m.isDeleted)
        .first(),
    [chat.id, chat.lastMessageAt]
  );

  if (isTyping) {
    return <p className="truncate text-[14px] font-medium text-[var(--primary)]">{t("chat_typing")}</p>;
  }

  const mine = last ? last.senderId === selfId : chat.lastMessageSenderId === selfId;
  let text: string;
  const encrypted =
    (last && last.contentType === "undecryptable") ||
    (!last && chat.lastMessagePreview === waitingPlaceholder());
  if (encrypted) {
    return (
      <p className="flex min-w-0 items-center gap-1 truncate text-[14px] italic text-[var(--text-tertiary)]">
        <Lock className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{t("chat_waiting_for_this_message")}</span>
      </p>
    );
  }
  if (last && last.contentType === "poll") {
    text = `${t("chat_poll")} · ${t("chat_preview_poll_options", { count: last.meta?.pollOptions?.length ?? 0 })}`;
  } else if (last && last.contentType === "voice_note") {
    const d = last.meta?.durationSecs;
    text = d ? `${t("chat_preview_voice")} (${Math.floor(d / 60)}:${String(Math.round(d % 60)).padStart(2, "0")})` : t("chat_preview_voice");
  } else if (last && last.contentType === "view_once") {
    text = t(last.meta?.viewOnce?.video ? "chat_preview_video" : "chat_preview_photo");
  } else if (last && PREVIEW_KEYS[last.contentType] && !last.meta?.text) {
    text = t(PREVIEW_KEYS[last.contentType]!);
  } else {
    const raw = last?.decodedText ?? chat.lastMessagePreview ?? "";
    // Unreadable messages are hidden everywhere; never show the placeholder here.
    text = raw === waitingPlaceholder() ? "" : raw.startsWith("__INDOO_V1__:") ? decodeRichPayload(raw).decodedText : raw;
  }
  text = text.trim();
  // Key-exchange control payload ({"senderId":…,"groupId":…}), not a message.
  if (/^\{.*"senderId"/s.test(text)) text = "";

  if (!text) {
    const hint = chat.kind === "group" ? t("chat_list_empty_group") : t("chat_list_empty_direct");
    return <p className="truncate text-[14px] italic text-[var(--text-tertiary)]">{hint}</p>;
  }

  const tick = (() => {
    if (!mine || !last) return null;
    if (last.status === -2) return <AlertCircle className="mr-1 inline h-3.5 w-3.5 text-[var(--error)]" />;
    if (last.status < 0) return <Clock className="mr-1 inline h-3.5 w-3.5 text-[var(--tick-sent)]" />;
    if (last.status === 0) return <Check className="mr-1 inline h-3.5 w-3.5 text-[var(--tick-sent)]" />;
    if (last.status === 1) return <CheckCheck className="mr-1 inline h-3.5 w-3.5 text-[var(--tick-delivered)]" />;
    return <CheckCheck className="mr-1 inline h-3.5 w-3.5 text-[var(--tick-read)]" />;
  })();

  return (
    <p className="truncate text-[14px] text-[var(--text-secondary)]">
      {tick}
      {mine ? t("chat_preview_you", { text }) : text}
    </p>
  );
}
