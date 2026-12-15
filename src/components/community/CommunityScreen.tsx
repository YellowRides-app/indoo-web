"use client";

import { useCallback, useEffect, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { AddCircle, Link1, More } from "iconsax-react";
import { Loader2 } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import {
  announcementOf,
  communityError,
  communityService,
  isCommunityAdmin,
  isCommunityOwner,
  joinedGroupsOf,
  otherGroupsOf,
  type Community,
  type CommunityGroup,
} from "@/services/communityService";
import { CommunityAvatar, CommunityGroupAvatar } from "@/components/community/CommunityAvatars";
import { GroupsToLinkSheet } from "@/components/community/CreateCommunityDialog";
import { CommunityMembersScreen } from "@/components/community/CommunityMembersScreen";
import { LabeledField, ScreenAppBar, Switch } from "@/components/community/CommunityUi";
import { AppDialog, ConfirmDialog, DialogActions, DialogButton, PromptDialog } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type Pending =
  | { kind: "join"; group: CommunityGroup }
  | { kind: "unlink"; group: CommunityGroup }
  | { kind: "leave" }
  | null;

/**
 * community_screen.dart: one community — announcements, the groups I am in,
 * the groups I can join with a tap, and admin tools. "Members" pushes
 * community_members_screen.dart inside the same pane.
 */
export function CommunityScreen({ communityId }: { communityId: string }) {
  const t = useT();
  const setActiveCommunityId = useChatStore((s) => s.setActiveCommunityId);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const bump = useChatStore((s) => s.bumpCommunities);
  const showToast = useChatStore((s) => s.showToast);

  const [community, setCommunity] = useState<Community | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [addExistingOpen, setAddExistingOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [showMembers, setShowMembers] = useState(false);

  const load = useCallback(() => {
    communityService
      .get(communityId)
      .then((c) => {
        setError(null);
        setCommunity(c);
      })
      .catch((e) => setError(communityError(e, t("community_load_failed"))));
  }, [communityId, t]);
  useEffect(load, [load]);

  const fail = (e: unknown) => showToast(communityError(e, t("community_action_failed")));
  const refresh = () => {
    load();
    bump();
  };
  const openChat = (conversationId?: string | null) => {
    if (!conversationId) return;
    setActiveCommunityId(null);
    setActiveChatId(conversationId);
  };
  const back = () => setActiveCommunityId(null);
  const backLabel = t("common_back", undefined, "Back");

  if (community && showMembers) {
    return <CommunityMembersScreen community={community} onBack={() => setShowMembers(false)} onChanged={refresh} />;
  }

  const admin = community ? isCommunityAdmin(community) : false;
  const owner = community ? isCommunityOwner(community) : false;
  const menuItem = "cursor-pointer rounded-[10px] px-3 py-2.5 outline-none hover:bg-[var(--chatlist-active)]";

  const menu = community && (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label="Menu"
          className="indoo-pressable flex h-[48px] w-[48px] items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
        >
          <More size={22} color="var(--text-primary)" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          className="z-50 min-w-[200px] rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-1.5 text-[15px] text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
        >
          <DropdownMenu.Item onSelect={() => setShowMembers(true)} className={menuItem}>
            {t("community_members")}
          </DropdownMenu.Item>
          {admin && (
            <DropdownMenu.Item
              onSelect={async () => {
                try {
                  const url = await communityService.inviteLink(community.id);
                  await navigator.clipboard.writeText(url);
                  showToast(t("community_invite_copied"));
                } catch (e) {
                  fail(e);
                }
              }}
              className={menuItem}
            >
              {t("community_invite_link")}
            </DropdownMenu.Item>
          )}
          {admin && (
            <DropdownMenu.Item
              onSelect={async () => {
                // Reset: revoke the old token, then copy a fresh link.
                try {
                  await communityService.revokeInviteLink(community.id);
                  const url = await communityService.inviteLink(community.id);
                  await navigator.clipboard.writeText(url);
                  showToast(`${t("group_invite_reset_hint")} · ${t("community_invite_copied")}`);
                } catch (e) {
                  fail(e);
                }
              }}
              className={menuItem}
            >
              {t("group_invite_reset")}
            </DropdownMenu.Item>
          )}
          {admin && (
            <DropdownMenu.Item onSelect={() => setSettingsOpen(true)} className={menuItem}>
              {t("community_settings")}
            </DropdownMenu.Item>
          )}
          <DropdownMenu.Item onSelect={() => setPending({ kind: "leave" })} className={cn(menuItem, "text-[var(--error)]")}>
            {owner ? t("community_deactivate") : t("community_leave")}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );

  const appBar = <ScreenAppBar onBack={back} backLabel={backLabel} hideBackWhenWide actions={menu} />;

  if (!community) {
    return (
      <div className="flex h-full flex-col bg-[var(--bg-primary)]">
        {appBar}
        <div className="flex flex-1 items-center justify-center p-6 text-center text-[14px] text-[var(--text-secondary)]">
          {error ?? <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />}
        </div>
      </div>
    );
  }

  const canCreate = admin || community.allowMemberSubgroups;
  const a = announcementOf(community);
  const joined = joinedGroupsOf(community);
  const others = otherGroupsOf(community);

  const section = (title: string) => (
    <p className="px-4 pb-2 pt-6 text-[13px] text-[var(--text-secondary)]">{title}</p>
  );
  const tile =
    "indoo-pressable flex min-h-[64px] w-full items-center gap-4 px-4 py-2 text-start enabled:hover:bg-[var(--chatlist-active)]";

  // ListTile.onLongPress (admins unlink a group) — right click / long press on the web.
  const groupTile = (g: CommunityGroup, canJoin: boolean) => (
    <button
      key={g.id}
      type="button"
      disabled={!canJoin && !g.conversationId && !admin}
      onClick={() => (canJoin ? setPending({ kind: "join", group: g }) : openChat(g.conversationId))}
      onContextMenu={(e) => {
        if (!admin) return;
        e.preventDefault();
        setPending({ kind: "unlink", group: g });
      }}
      className={tile}
    >
      <CommunityGroupAvatar iconUrl={g.iconUrl} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] text-[var(--text-primary)]">{g.name}</span>
        <span className="block text-[13px] text-[var(--text-secondary)]">
          {t("community_member_count", { count: g.memberCount })}
        </span>
      </span>
      {canJoin && (
        <span className="rounded-[20px] px-3 py-2 text-[14px] font-semibold text-[var(--primary)]">
          {t("community_join")}
        </span>
      )}
    </button>
  );

  const linked = new Set(community.groups.map((g) => g.conversationId).filter(Boolean) as string[]);

  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)]">
      {appBar}

      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] pb-12">
          <div className="flex flex-col items-center px-4 pt-2 text-center">
            <CommunityAvatar iconUrl={community.iconUrl} size={80} />
            <h2 className="mt-3 text-[20px] font-semibold text-[var(--text-primary)]">{community.name}</h2>
            <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
              {t("community_subtitle", { count: community.memberCount })}
            </p>
            {community.description && (
              <p className="mt-3 whitespace-pre-wrap text-[15px] text-[var(--text-primary)]">{community.description}</p>
            )}
          </div>

          {a && (
            <>
              {section(t("community_announcements"))}
              <button
                type="button"
                disabled={!a.conversationId}
                onClick={() => openChat(a.conversationId)}
                className={tile}
              >
                <CommunityGroupAvatar iconUrl={a.iconUrl} announcement />
                <span className="min-w-0">
                  <span className="block text-[16px] text-[var(--text-primary)]">{t("community_announcements")}</span>
                  <span className="block text-[13px] text-[var(--text-secondary)]">
                    {admin ? t("community_announcements_admin_hint") : t("community_announcements_member_hint")}
                  </span>
                </span>
              </button>
            </>
          )}
          {joined.length > 0 && (
            <>
              {section(t("community_groups_you_are_in"))}
              {joined.map((g) => groupTile(g, false))}
            </>
          )}
          {others.length > 0 && (
            <>
              {section(t("community_groups_you_can_join"))}
              {others.map((g) => groupTile(g, true))}
            </>
          )}
          {(admin || canCreate) && (
            <>
              {section(t("community_manage_groups"))}
              {canCreate && (
                <button type="button" onClick={() => setCreateGroupOpen(true)} className={tile}>
                  <span className="flex w-[48px] justify-center">
                    <AddCircle size={24} color="var(--primary)" />
                  </span>
                  <span className="text-[16px] text-[var(--text-primary)]">{t("community_create_group")}</span>
                </button>
              )}
              {admin && (
                <button type="button" onClick={() => setAddExistingOpen(true)} className={tile}>
                  <span className="flex w-[48px] justify-center">
                    <Link1 size={24} color="var(--primary)" />
                  </span>
                  <span>
                    <span className="block text-[16px] text-[var(--text-primary)]">{t("community_add_existing_groups")}</span>
                    <span className="block text-[13px] text-[var(--text-secondary)]">
                      {t("community_group_count", { count: community.groups.length, cap: community.groupCap })}
                    </span>
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Join / unlink / leave confirmations */}
      <ConfirmDialog
        open={pending?.kind === "join"}
        title={pending?.kind === "join" ? t("community_join_group_title", { name: pending.group.name }) : ""}
        message={t("community_join_group_body")}
        confirmLabel={t("community_join")}
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          if (pending?.kind !== "join") return;
          const g = pending.group;
          setPending(null);
          try {
            const conv = await communityService.joinGroup(community.id, g);
            refresh();
            openChat(conv);
          } catch (e) {
            fail(e);
          }
        }}
      />
      <ConfirmDialog
        open={pending?.kind === "unlink"}
        title={pending?.kind === "unlink" ? t("community_remove_group_title", { name: pending.group.name }) : ""}
        message={t("community_remove_group_body")}
        confirmLabel={t("community_remove")}
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          if (pending?.kind !== "unlink") return;
          const g = pending.group;
          setPending(null);
          try {
            await communityService.unlinkGroup(community.id, g.id);
            refresh();
          } catch (e) {
            fail(e);
          }
        }}
      />
      <ConfirmDialog
        open={pending?.kind === "leave"}
        title={owner ? t("community_deactivate_title") : t("community_leave_title")}
        message={owner ? t("community_deactivate_body") : t("community_leave_body")}
        confirmLabel={owner ? t("community_deactivate") : t("community_leave")}
        onCancel={() => setPending(null)}
        onConfirm={async () => {
          setPending(null);
          try {
            if (owner) await communityService.deactivate(community.id);
            else await communityService.leave(community.id);
            bump();
            setActiveCommunityId(null);
          } catch (e) {
            fail(e);
          }
        }}
      />

      <PromptDialog
        open={createGroupOpen}
        title={t("community_create_group")}
        placeholder={t("community_group_name")}
        okLabel={t("community_create")}
        maxLength={100}
        onCancel={() => setCreateGroupOpen(false)}
        onSubmit={async (name) => {
          setCreateGroupOpen(false);
          try {
            const conv = await communityService.createGroup(community.id, name);
            refresh();
            openChat(conv);
          } catch (e) {
            fail(e);
          }
        }}
      />

      <GroupsToLinkSheet
        open={addExistingOpen}
        exclude={linked}
        onClose={() => setAddExistingOpen(false)}
        onPicked={async (ids) => {
          setAddExistingOpen(false);
          if (!ids.length) return;
          try {
            await communityService.linkGroups(community.id, ids);
            refresh();
          } catch (e) {
            fail(e);
          }
        }}
      />

      <SettingsDialog
        open={settingsOpen}
        community={community}
        onClose={() => setSettingsOpen(false)}
        onSave={async (patch) => {
          setSettingsOpen(false);
          try {
            await communityService.update(community.id, patch);
            refresh();
          } catch (e) {
            fail(e);
          }
        }}
      />
    </div>
  );
}

/** _CommunityMenu._settings: name, description and "members can create groups". */
function SettingsDialog({
  open,
  community,
  onClose,
  onSave,
}: {
  open: boolean;
  community: Community;
  onClose: () => void;
  onSave: (patch: { name: string; description: string; allowMemberSubgroups: boolean }) => void;
}) {
  const t = useT();
  const [name, setName] = useState(community.name);
  const [description, setDescription] = useState(community.description ?? "");
  const [allow, setAllow] = useState(community.allowMemberSubgroups);
  useEffect(() => {
    if (open) {
      setName(community.name);
      setDescription(community.description ?? "");
      setAllow(community.allowMemberSubgroups);
    }
  }, [open, community]);
  return (
    <AppDialog open={open} onOpenChange={(o) => !o && onClose()} title={t("community_settings")}>
      <div className="mt-2">
        <LabeledField label={t("community_name")} value={name} onChange={setName} maxLength={100} />
        <LabeledField
          label={t("community_description")}
          value={description}
          onChange={setDescription}
          maxLength={2048}
          multiline
          minRows={1}
          maxRows={4}
        />
        <label className="flex cursor-pointer items-center justify-between gap-3 py-2 text-[16px] text-[var(--text-primary)]">
          <span>{t("community_allow_member_groups")}</span>
          <Switch checked={allow} onChange={setAllow} />
        </label>
      </div>
      <DialogActions>
        <DialogButton onClick={onClose}>{t("common_cancel")}</DialogButton>
        <DialogButton
          onClick={() =>
            onSave({ name: name.trim(), description: description.trim(), allowMemberSubgroups: allow })
          }
        >
          {t("community_save")}
        </DialogButton>
      </DialogActions>
    </AppDialog>
  );
}
