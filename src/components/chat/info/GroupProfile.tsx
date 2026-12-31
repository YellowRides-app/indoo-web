"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronRight, MoreVertical, Timer } from "lucide-react";
import {
  ArrowRight3,
  Brush2,
  DocumentDownload,
  Edit,
  Folder2,
  Gallery,
  Link,
  Lock,
  Microphone,
  Note1,
  Notification,
  SearchNormal,
  SecuritySafe,
  Setting2,
  Star,
  User as UserIcon,
  UserAdd,
} from "iconsax-react";
import { indooDb, type LocalChat } from "@/db/indooDb";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import { chatService } from "@/services/chatService";
import { groupService } from "@/services/groupService";
import { DpViewerModal } from "@/components/common/DpViewerModal";
import { useAuthedSrc } from "@/components/status/statusApi";
import { startGroupCall } from "@/components/calls/groupCallController";
import { ConfirmDialog } from "@/components/common/Dialogs";
import type { GroupMember } from "@/types/api";
import { useT } from "@/lib/i18n";
import {
  AppBarIconButton,
  DESTRUCTIVE,
  InfoScreen,
  SUCCESS,
  SectionCard,
  SectionItem,
  serverMessage,
  toast,
} from "./InfoUi";
import {
  AddToListSheet,
  ChatLockDialog,
  ClearChatDialog,
  DisappearingSheet,
  GroupReportSheet,
  ManageStorageSheet,
  MuteSheet,
  SaveToPhotosSheet,
  SecuritySheet,
  disappearLabel,
  exportChat,
  readSaveToPhotos,
  saveToPhotosLabel,
  toggleFavourite,
  type SaveToPhotos,
} from "./infoActions";
import {
  AddMembersSheet,
  GroupSettingsSheet,
  announcementCommunityOf,
  InviteLinkSheet,
  fetchGroupRaw,
  planExitGroup,
  runExitPlan,
  type ExitPlan,
} from "./groupSheets";
import type { InfoRoute } from "./routes";

export interface MemberInfo {
  userId: string;
  role: string;
  name: string;
  isMe: boolean;
}

const isAdminRole = (role: string) => role === "ADMIN" || role === "OWNER";

/** group_chat_service.dart fetchMembers: names from contacts, admins first, "You" first. */
export function useGroupMembers(groupId: string, version: number) {
  const t = useT();
  const selfId = useAuthStore((s) => s.user?.userId);
  const contacts = useLiveQuery(() => indooDb.contacts.toArray(), [], []);
  const [raw, setRaw] = useState<GroupMember[] | null>(null);
  const [error, setError] = useState(false);
  const [bump, setBump] = useState(0);

  useEffect(() => {
    let alive = true;
    setError(false);
    chatService
      .getGroupMembers(groupId)
      .then((list) => alive && setRaw(list))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [groupId, version, bump]);

  const members = useMemo<MemberInfo[] | null>(() => {
    if (!raw) return null;
    const byId = new Map((contacts ?? []).map((c) => [c.userId, c]));
    const list = raw.map((m) => {
      const isMe = m.userId === selfId;
      const c = byId.get(m.userId);
      const name = isMe ? t("common_you") : c?.displayName?.trim() || m.displayName?.trim() || c?.phone || "Member";
      return { userId: m.userId, role: m.role, name, isMe };
    });
    const rank = (r: string) => (isAdminRole(r) ? 0 : 2);
    return list.sort((a, b) => {
      const r = rank(a.role) - rank(b.role);
      if (r !== 0) return r;
      return a.isMe ? -1 : b.isMe ? 1 : a.name.localeCompare(b.name);
    });
  }, [raw, contacts, selfId, t]);

  const reload = useCallback(() => setBump((b) => b + 1), []);
  return { members, error, reload };
}

/** groupProfileControllerProvider: local copy first, then the server's. */
function useGroupDetails(chat: LocalChat, version: number) {
  const [server, setServer] = useState<{ title?: string; description: string; avatarUrl: string; memberCount?: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fetchGroupRaw(chat.id)
      .then((g) => {
        if (!alive || !Object.keys(g).length) return;
        const avatar = String(g.avatarThumbnailUrl ?? g.iconUrl ?? "");
        const title = typeof g.name === "string" ? g.name : undefined;
        setServer({
          title,
          description: typeof g.description === "string" ? g.description : "",
          avatarUrl: avatar.startsWith("http") ? avatar : "",
          memberCount: typeof g.memberCount === "number" ? g.memberCount : undefined,
        });
        const patch: Partial<LocalChat> = {};
        if (title && title !== chat.title) patch.title = title;
        if (avatar.startsWith("http") && avatar !== chat.avatarUrl) patch.avatarUrl = avatar;
        if (Object.keys(patch).length) indooDb.chats.update(chat.id, patch).catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id, version]);
  return {
    title: server?.title || chat.title,
    description: server?.description ?? "",
    avatarUrl: server?.avatarUrl ?? (chat.avatarUrl?.startsWith("http") ? chat.avatarUrl : ""),
    memberCount: server?.memberCount ?? chat.memberCount ?? 0,
  };
}

export function GroupAvatar({ url, size, ring }: { url: string; size: number; ring?: boolean }) {
  // `<base>/media/{id}/file` icons need the bearer token (phone: media_auth.dart).
  const src = useAuthedSrc(url || null);
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--bg-secondary)]"
      style={{
        width: size,
        height: size,
        padding: ring ? 3 : 0,
        border: ring ? "3px solid color-mix(in srgb, var(--primary) 70%, transparent)" : undefined,
        boxShadow: "0 6px 18px color-mix(in srgb, var(--text-primary) 10%, transparent)",
      }}
    >
      {url && src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full rounded-full object-cover" />
      ) : (
        <UserIcon size={size * 0.4} color="var(--text-tertiary)" />
      )}
    </span>
  );
}

type Sheet =
  | "lists"
  | "disappear"
  | "mute"
  | "save"
  | "storage"
  | "lock"
  | "security"
  | "settings"
  | "invite"
  | "addMembers"
  | "clear"
  | "report"
  | null;

/** group_profile_screen.dart: the "Group info" screen. */
export function GroupProfile({
  chat,
  version,
  onClose,
  onOpenSearch,
  push,
  onLeft,
}: {
  chat: LocalChat;
  version: number;
  onClose: () => void;
  onOpenSearch?: () => void;
  push: (r: InfoRoute) => void;
  onLeft: () => void;
}) {
  const t = useT();
  const selfId = useAuthStore((s) => s.user?.userId);
  const locked = useChatStore((s) => s.lockedChatIds.includes(chat.id));
  const group = useGroupDetails(chat, version);
  const { members, error: membersError, reload: reloadMembers } = useGroupMembers(chat.id, version);
  const [sheet, setSheet] = useState<Sheet>(null);
  const customLists = useChatStore((s) => s.customLists);
  const listNames = customLists.filter((l) => l.chatIds.includes(chat.id)).map((l) => l.name);
  const [saveToPhotos, setSaveToPhotos] = useState<SaveToPhotos>("byDefault");
  const [exitPlan, setExitPlan] = useState<ExitPlan | null>(null);
  const [announcementRole, setAnnouncementRole] = useState<"owner" | "member" | null>(null);
  const [dpOpen, setDpOpen] = useState(false);

  useEffect(() => setSaveToPhotos(readSaveToPhotos(chat.id)), [chat.id]);
  useEffect(() => {
    let alive = true;
    announcementCommunityOf(chat.id).then((c) => {
      if (alive) setAnnouncementRole(c ? (c.myRole === "OWNER" ? "owner" : "member") : null);
    });
    return () => {
      alive = false;
    };
  }, [chat.id]);

  const starredCount =
    useLiveQuery(
      () => indooDb.messages.where("conversationId").equals(chat.id).filter((m) => Boolean(m.isStarred && !m.isDeleted)).count(),
      [chat.id]
    ) ?? 0;

  const me = members?.find((m) => m.isMe);
  const isAdmin = Boolean(me && isAdminRole(me.role));
  const memberCount = members?.length || group.memberCount;

  const startVoiceChat = async () => {
    onClose();
    await startGroupCall(chat.id, "audio");
  };

  const askExit = async () => {
    try {
      setExitPlan(await planExitGroup(chat.id, selfId));
    } catch (e) {
      toast(serverMessage(e, "Could not exit group. Try again."));
    }
  };

  const exitDialog = (() => {
    if (!exitPlan) return null;
    if (exitPlan.kind === "community") {
      return exitPlan.owner
        ? { title: t("community_deactivate_title"), message: t("community_deactivate_body"), confirm: t("community_deactivate") }
        : { title: t("community_leave_title"), message: t("community_leave_body"), confirm: t("community_leave") };
    }
    return exitPlan.kind === "deleteOnly"
      ? { title: t("groups_delete_group_title"), message: t("groups_delete_left_group_message"), confirm: t("groups_delete_chat") }
      : { title: t("groups_exit_group"), message: t("groups_you_will_stop_receiving_messages"), confirm: t("groups_exit") };
  })();

  return (
    <InfoScreen
      onBack={onClose}
      title={t("group_info_title")}
      actions={
        <AppBarIconButton onClick={() => push({ name: "edit" })} label={t("group_edit_title")}>
          <Edit size={22} color="currentColor" />
        </AppBarIconButton>
      }
    >
      {/* Header */}
      <div className="flex flex-col items-center px-4 pb-4 pt-2 text-center">
        <button
          type="button"
          aria-label={group.title}
          onClick={() => group.avatarUrl && setDpOpen(true)}
          className="indoo-pressable cursor-pointer rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
        >
          <GroupAvatar url={group.avatarUrl} size={104} />
        </button>
        <h3 className="mt-5 line-clamp-2 px-6 text-[20px] font-bold text-[var(--text-primary)]">{group.title}</h3>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          <span className="text-[13px] text-[var(--text-secondary)]">{t("camera_group_label")}</span>
          <span className="h-1 w-1 rounded-full bg-[var(--text-tertiary)]" />
          <span className="text-[13px] font-semibold text-[var(--primary)]">{t("chat_group_members", { count: memberCount })}</span>
        </div>
      </div>

      {/* Quick actions */}
      <div className="flex gap-2 px-4 pt-3">
        <QuickAction icon={<Microphone size={24} color="var(--primary)" />} label={t("group_voice_chat")} onClick={startVoiceChat} />
        <QuickAction icon={<UserAdd size={24} color="var(--primary)" />} label={t("group_add_members")} onClick={() => setSheet("addMembers")} />
        <QuickAction
          icon={<SearchNormal size={24} color="var(--primary)" />}
          label={t("chat_action_search")}
          onClick={() => {
            onOpenSearch?.();
            onClose();
          }}
        />
      </div>

      {group.description.trim() && (
        <SectionCard>
          <SectionItem icon={<Note1 size={20} color="currentColor" />} title={t("group_description_label")} subtitle={group.description.trim()} isLast />
        </SectionCard>
      )}

      <SectionCard>
        <SectionItem icon={<Gallery size={20} color="currentColor" />} title={t("group_media_links_docs")} onClick={() => push({ name: "media" })} />
        <SectionItem icon={<Folder2 size={20} color="currentColor" />} title={t("group_manage_storage")} onClick={() => setSheet("storage")} />
        <SectionItem
          icon={<Star size={20} color="currentColor" />}
          title={t("group_starred")}
          trailingText={starredCount === 0 ? t("group_none") : String(starredCount)}
          isLast
          onClick={() => push({ name: "starred" })}
        />
      </SectionCard>

      <SectionCard>
        <SectionItem
          icon={<Notification size={20} color="currentColor" />}
          title={t("profile_notifications")}
          subtitle={t("profile_notifications_subtitle")}
          trailingText={chat.isMuted ? t("mute_state_on") : null}
          onClick={() => setSheet("mute")}
        />
        <SectionItem icon={<Brush2 size={20} color="currentColor" />} title={t("group_chat_theme")} onClick={() => push({ name: "theme" })} />
        <SectionItem
          icon={<DocumentDownload size={20} color="currentColor" />}
          title={t("group_save_to_photos")}
          trailingText={saveToPhotosLabel(t, saveToPhotos)}
          isLast
          onClick={() => setSheet("save")}
        />
      </SectionCard>

      <SectionCard>
        <SectionItem
          icon={<Lock size={20} color="currentColor" />}
          title={t("chat_action_lock")}
          trailingText={locked ? t("chat_lock_state_on") : null}
          onClick={() => setSheet("lock")}
        />
        <SectionItem
          icon={<Timer className="h-5 w-5" />}
          title={t("disappear_title")}
          trailingText={disappearLabel(t, chat.disappearingTtl)}
          onClick={() => setSheet("disappear")}
        />
        <SectionItem
          icon={<SecuritySafe size={20} color="currentColor" />}
          title={t("profile_privacy")}
          subtitle={t("chat_encryption_notice")}
          isLast
          onClick={() => setSheet("security")}
        />
      </SectionCard>

      {isAdmin && (
        <SectionCard>
          <SectionItem icon={<Setting2 size={20} color="currentColor" />} title={t("group_settings")} onClick={() => setSheet("settings")} />
          <SectionItem icon={<Link size={20} color="currentColor" />} title={t("group_invite_via_link")} isLast onClick={() => setSheet("invite")} />
        </SectionCard>
      )}

      <div className="flex items-center px-4 pb-3 pt-8">
        <p className="flex-1 text-[15px] font-bold text-[var(--text-primary)]">{t("chat_group_members", { count: memberCount })}</p>
        <button
          type="button"
          onClick={() => push({ name: "members", search: true })}
          aria-label={t("chat_action_search")}
          title={t("chat_action_search")}
          className="rounded-full p-2 text-[var(--text-tertiary)] hover:bg-[var(--chatlist-active)]"
        >
          <SearchNormal size={20} color="currentColor" />
        </button>
      </div>
      <SectionCard className="mt-0">
        <GroupMembersList
          groupId={chat.id}
          members={members}
          error={membersError}
          limit={5}
          onChanged={reloadMembers}
          onSeeAll={() => push({ name: "members", search: false })}
        />
      </SectionCard>

      <SectionCard>
        <SectionItem
          title={chat.isFavourite ? t("fav_remove_row") : t("group_add_to_favourites")}
          color={SUCCESS}
          onClick={() => toggleFavourite(t, chat)}
        />
        <SectionItem
          title={t("chat_action_add_to_list")}
          color={SUCCESS}
          trailingText={listNames.length ? listNames.join(", ") : null}
          onClick={() => setSheet("lists")}
        />
        <SectionItem
          title={t("chat_action_export")}
          color={SUCCESS}
          onClick={() => exportChat({ ...chat, title: group.title }, t("common_you"))}
        />
        <SectionItem title={t("chat_action_clear")} color={DESTRUCTIVE} isLast onClick={() => setSheet("clear")} />
      </SectionCard>

      <SectionCard>
        <SectionItem
          title={
            announcementRole === null
              ? t("group_exit_group")
              : announcementRole === "owner"
                ? t("community_deactivate")
                : t("community_leave")
          }
          color={DESTRUCTIVE}
          onClick={askExit}
        />
        <SectionItem title={t("chat_action_report")} color={DESTRUCTIVE} isLast onClick={() => setSheet("report")} />
      </SectionCard>
      <div className="h-10" />

      <MuteSheet chat={chat} open={sheet === "mute"} onClose={() => setSheet(null)} />
      <SaveToPhotosSheet chatId={chat.id} open={sheet === "save"} onClose={() => setSheet(null)} onChanged={setSaveToPhotos} />
      <ManageStorageSheet chatId={chat.id} open={sheet === "storage"} onClose={() => setSheet(null)} />
      <ChatLockDialog chat={chat} open={sheet === "lock"} onClose={() => setSheet(null)} />
      <DisappearingSheet chat={chat} open={sheet === "disappear"} onClose={() => setSheet(null)} />
      <AddToListSheet chatId={chat.id} open={sheet === "lists"} onClose={() => setSheet(null)} />
      <SecuritySheet
        open={sheet === "security"}
        onClose={() => setSheet(null)}
        members={(members ?? []).filter((m) => !m.isMe)}
      />
      <GroupSettingsSheet groupId={chat.id} open={sheet === "settings"} onClose={() => setSheet(null)} />
      <InviteLinkSheet groupId={chat.id} open={sheet === "invite"} onClose={() => setSheet(null)} />
      <AddMembersSheet
        groupId={chat.id}
        existingIds={(members ?? []).map((m) => m.userId)}
        open={sheet === "addMembers"}
        onClose={() => setSheet(null)}
        onAdded={reloadMembers}
      />
      <ClearChatDialog chatId={chat.id} open={sheet === "clear"} onClose={() => setSheet(null)} />
      <GroupReportSheet chatId={chat.id} open={sheet === "report"} onClose={() => setSheet(null)} onLeft={onLeft} />
      <ConfirmDialog
        open={exitDialog !== null}
        title={exitDialog?.title ?? ""}
        message={exitDialog?.message}
        confirmLabel={exitDialog?.confirm ?? ""}
        destructive
        onCancel={() => setExitPlan(null)}
        onConfirm={async () => {
          const plan = exitPlan;
          setExitPlan(null);
          if (!plan) return;
          try {
            await runExitPlan(plan, chat.id);
            onLeft();
          } catch (e) {
            toast(serverMessage(e, "Could not exit group. Try again."));
          }
        }}
      />
      <DpViewerModal
        open={dpOpen}
        onClose={() => setDpOpen(false)}
        name={group.title}
        subtitle={t("chat_group_members", { count: memberCount })}
        src={group.avatarUrl || null}
      />
    </InfoScreen>
  );
}

function QuickAction({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="indoo-pressable flex min-w-0 flex-1 flex-col items-center justify-center rounded-[16px] px-2 py-4 transition-colors hover:brightness-95"
      style={{ background: "color-mix(in srgb, var(--bg-secondary) 85%, transparent)" }}
    >
      {icon}
      <span className="mt-2 max-w-full truncate text-[12px] font-semibold text-[var(--text-secondary)]">{label}</span>
    </button>
  );
}

/** _GroupMembersList: admins get Make/Dismiss admin and Remove. */
export function GroupMembersList({
  groupId,
  members,
  error,
  limit,
  query = "",
  onChanged,
  onSeeAll,
}: {
  groupId: string;
  members: MemberInfo[] | null;
  error: boolean;
  limit?: number;
  query?: string;
  onChanged: () => void;
  onSeeAll?: () => void;
}) {
  const t = useT();
  const [removing, setRemoving] = useState<MemberInfo | null>(null);
  const [newOwner, setNewOwner] = useState<MemberInfo | null>(null);

  if (error) return <MemberItem title={t("groups_could_not_load_members")} isLast />;
  if (!members)
    return (
      <div className="flex justify-center p-4">
        <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
      </div>
    );

  const myRole = members.find((m) => m.isMe)?.role ?? "MEMBER";
  const q = query.trim().toLowerCase();
  const filtered = q ? members.filter((m) => m.name.toLowerCase().includes(q)) : members;
  const shown = limit === undefined ? filtered : filtered.slice(0, limit);
  const hasMore = limit !== undefined && filtered.length > shown.length;
  if (shown.length === 0) return <MemberItem title={t("group_members_no_results")} isLast />;

  const setAdmin = async (m: MemberInfo, admin: boolean) => {
    try {
      if (admin) await chatService.promoteGroupMember(groupId, m.userId);
      else await chatService.demoteGroupMember(groupId, m.userId);
      onChanged();
    } catch (e) {
      toast(serverMessage(e, t("groups_admin_change_failed")));
    }
  };

  // Member options → Message: open (or create) the 1:1 chat with them.
  const messageMember = async (m: MemberInfo) => {
    try {
      const chat = await chatService.createDirectConversation(m.userId);
      useChatStore.getState().setActiveChatId(chat.id);
    } catch (e) {
      toast(serverMessage(e, t("web_could_not_start_conversation", undefined, "Could not start conversation")));
    }
  };

  const roleLabel = (role: string) =>
    role === "OWNER" ? t("community_role_owner") : isAdminRole(role) ? t("groups_role_admin") : t("groups_role_member");
  const itemCls =
    "cursor-pointer px-4 py-2.5 outline-none hover:bg-[var(--chatlist-active)] data-[highlighted]:bg-[var(--chatlist-active)]";

  return (
    <>
      {shown.map((m, i) => {
        const canManage = isAdminRole(myRole) && !m.isMe && m.role !== "OWNER";
        const canTransfer = myRole === "OWNER" && !m.isMe;
        const targetIsAdmin = isAdminRole(m.role);
        return (
          <MemberItem
            key={m.userId}
            title={m.name}
            subtitle={roleLabel(m.role)}
            isLast={i === shown.length - 1 && !hasMore}
            trailing={
              !m.isMe ? (
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <button
                      type="button"
                      aria-label={t("groups_member_options")}
                      title={t("groups_member_options")}
                      className="rounded-full p-2 text-[var(--text-tertiary)] hover:bg-[var(--chatlist-active)]"
                    >
                      <MoreVertical className="h-5 w-5" />
                    </button>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      align="end"
                      className="z-[62] min-w-[190px] rounded-[12px] bg-[var(--bg-secondary)] py-1.5 text-[15px] text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
                    >
                      <DropdownMenu.Item onSelect={() => void messageMember(m)} className={itemCls}>
                        {t("chat_message")}
                      </DropdownMenu.Item>
                      {canManage && (
                        <DropdownMenu.Item onSelect={() => setAdmin(m, !targetIsAdmin)} className={itemCls}>
                          {targetIsAdmin ? t("groups_dismiss_as_admin") : t("groups_make_group_admin")}
                        </DropdownMenu.Item>
                      )}
                      {canTransfer && (
                        <DropdownMenu.Item onSelect={() => setNewOwner(m)} className={itemCls}>
                          {t("groups_make_group_owner")}
                        </DropdownMenu.Item>
                      )}
                      {canManage && (
                        <DropdownMenu.Item onSelect={() => setRemoving(m)} className={`${itemCls} text-[var(--error)]`}>
                          {t("groups_remove")}
                        </DropdownMenu.Item>
                      )}
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              ) : undefined
            }
          />
        );
      })}
      {hasMore && (
        <button
          type="button"
          onClick={onSeeAll}
          className="flex w-full items-center px-4 py-3.5 text-left hover:bg-[var(--chatlist-active)]"
        >
          <span className="flex-1 text-[15px] font-semibold text-[var(--primary)]">
            {t("group_see_all")} ({filtered.length})
          </span>
          <ChevronRight className="h-5 w-5 text-[var(--primary)]" />
        </button>
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t("groups_remove_name", { name: removing?.name ?? "" })}
        message={t("groups_they_will_no_longer_receive")}
        confirmLabel={t("groups_remove")}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const m = removing;
          setRemoving(null);
          if (!m) return;
          try {
            await chatService.removeGroupMember(groupId, m.userId);
            onChanged();
          } catch (e) {
            toast(serverMessage(e, "Could not remove member. Try again."));
          }
        }}
      />
      <ConfirmDialog
        open={newOwner !== null}
        title={t("groups_make_name_the_group_owner", { name: newOwner?.name ?? "" })}
        message={t("groups_they_will_get_full_control")}
        confirmLabel={t("groups_make_owner")}
        onCancel={() => setNewOwner(null)}
        onConfirm={async () => {
          const m = newOwner;
          setNewOwner(null);
          if (!m) return;
          try {
            await groupService.transferOwnership(groupId, m.userId);
            onChanged();
          } catch (e) {
            toast(serverMessage(e, t("groups_admin_change_failed")));
          }
        }}
      />
    </>
  );
}

function MemberItem({
  title,
  subtitle,
  isLast,
  trailing,
}: {
  title: string;
  subtitle?: string;
  isLast?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-4 px-4 py-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--bg-primary)] text-[15px] font-bold text-[var(--primary)]">
          {Array.from(title)[0]?.toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-[var(--text-primary)]">{title}</span>
          {subtitle && <span className="block text-[12px] text-[var(--text-tertiary)]">{subtitle}</span>}
        </span>
        {trailing ?? (
          <span className="text-[var(--text-tertiary)] opacity-70">
            <ArrowRight3 size={16} color="currentColor" className="rtl:rotate-180" />
          </span>
        )}
      </div>
      {!isLast && (
        <div className="ml-[76px] mr-4 h-[0.5px]" style={{ background: "color-mix(in srgb, var(--text-primary) 8%, transparent)" }} />
      )}
    </div>
  );
}

/** GroupMembersScreen: every member, with a search box. */
export function GroupMembersScreen({
  groupId,
  search,
  version,
  onBack,
}: {
  groupId: string;
  search: boolean;
  version: number;
  onBack: () => void;
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  const { members, error, reload } = useGroupMembers(groupId, version);
  return (
    <InfoScreen
      title={<span className="font-normal">{members ? t("chat_group_members", { count: members.length }) : t("group_see_all")}</span>}
      centerTitle={false}
      onBack={onBack}
    >
      <div className="pb-6 pt-2">
        <div className="px-4">
          <label className="flex h-12 items-center gap-3 rounded-[14px] px-3" style={{ background: "color-mix(in srgb, var(--bg-secondary) 60%, transparent)" }}>
            <SearchNormal size={18} color="var(--text-tertiary)" />
            <input
              autoFocus={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("chat_action_search")}
              className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--text-primary)] outline-none placeholder:text-[var(--input-placeholder)]"
            />
          </label>
        </div>
        <div className="h-1" />
        <SectionCard>
          <GroupMembersList groupId={groupId} members={members} error={error} query={query} onChanged={reload} />
        </SectionCard>
      </div>
    </InfoScreen>
  );
}
