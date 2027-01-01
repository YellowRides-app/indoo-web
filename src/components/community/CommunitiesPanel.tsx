"use client";

import { useCallback, useEffect, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Add, ArrowRight3, More, People } from "iconsax-react";
import { Loader2 } from "lucide-react";
import { useChatStore } from "@/store/useChatStore";
import {
  announcementOf,
  communityError,
  communityService,
  consumeCreateCommunityRequest,
  joinedGroupsOf,
  type Community,
  type CommunityGroup,
} from "@/services/communityService";
import { CommunityAvatar, CommunityGroupAvatar } from "@/components/community/CommunityAvatars";
import { CreateCommunityScreen } from "@/components/community/CreateCommunityDialog";
import { PromptDialog } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The Communities tab (communities_screen.dart): "New community", then one
 * card per community with its announcement group, up to two joined groups
 * and "View all".
 */
export function CommunitiesPanel() {
  const t = useT();
  const version = useChatStore((s) => s.communitiesVersion);
  const bump = useChatStore((s) => s.bumpCommunities);
  const activeCommunityId = useChatStore((s) => s.activeCommunityId);
  const setActiveCommunityId = useChatStore((s) => s.setActiveCommunityId);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const showToast = useChatStore((s) => s.showToast);

  const [list, setList] = useState<Community[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(() => {
    communityService
      .list()
      .then((l) => {
        setFailed(false);
        setList(l);
        const curActive = useChatStore.getState().activeCommunityId;
        if (curActive && !l.some((c) => c.id === curActive)) {
          setActiveCommunityId(null);
        }
      })
      .catch(() => {
        setFailed(true);
        setList((prev) => prev ?? []);
      });
  }, [setActiveCommunityId]);

  useEffect(load, [load, version]);
  useEffect(() => {
    if (consumeCreateCommunityRequest()) setCreateOpen(true);
  }, []);

  const openCommunity = (id: string) => {
    setActiveChatId(null);
    setActiveCommunityId(id);
  };
  const openGroup = (g: CommunityGroup) => {
    if (!g.conversationId) return;
    setActiveCommunityId(null);
    setActiveChatId(g.conversationId);
  };

  const joinWithLink = async (link: string) => {
    setJoinOpen(false);
    // A group invite link (…/invite/<token>) joins the group instead.
    const groupToken = /\/invite\/([A-Za-z0-9_-]+)/.exec(link)?.[1];
    if (groupToken) {
      try {
        const conversationId = await communityService.joinGroupViaLink(groupToken);
        if (conversationId) {
          setActiveCommunityId(null);
          setActiveChatId(conversationId);
        }
      } catch (e) {
        showToast(communityError(e, t("group_invite_invalid")));
      }
      return;
    }
    // Accept the whole link or just the token after `/community/`.
    const token = link.split("/").filter(Boolean).pop() || link;
    try {
      const c = await communityService.joinViaInvite(token);
      bump();
      openCommunity(c.id);
    } catch (e) {
      showToast(communityError(e, t("community_invalid_link")));
    }
  };

  const row = "indoo-pressable flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-[var(--chatlist-active)]";

  return (
    <aside className="flex h-full w-full flex-col border-r border-[var(--chatlist-divider)] bg-[var(--chatlist-bg)]">
      <header className="flex h-[56px] shrink-0 items-center justify-between border-b border-[var(--appbar-border)] bg-[var(--appbar-bg)] px-4">
        <h1 className="text-[18px] font-semibold text-[var(--appbar-text)]">{t("community_tab_title")}</h1>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              aria-label="Menu"
              className="indoo-pressable flex h-[40px] w-[40px] items-center justify-center rounded-full hover:bg-[var(--chatlist-active)]"
            >
              <More size={22} color="var(--appbar-icons)" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              className="z-50 min-w-[190px] rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-1.5 text-[14px] text-[var(--text-primary)] shadow-[var(--shadow-modal)]"
            >
              <DropdownMenu.Item
                onSelect={() => setJoinOpen(true)}
                className="cursor-pointer rounded-[10px] px-3 py-2 outline-none hover:bg-[var(--chatlist-active)]"
              >
                {t("community_join_with_link")}
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* New community */}
        <button type="button" onClick={() => setCreateOpen(true)} className={cn(row, "py-3")}>
          <span className="relative">
            <CommunityAvatar size={48} />
            <span className="absolute -bottom-1 -end-1 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary)]">
              <Add size={14} color="#fff" />
            </span>
          </span>
          <span className="text-[16px] text-[var(--text-primary)]">{t("community_new")}</span>
        </button>

        {list === null ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
          </div>
        ) : failed ? (
          <div className="px-6 py-16 text-center">
            <p className="text-[14px] text-[var(--text-secondary)]">{t("community_load_failed")}</p>
          </div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <People size={48} color="var(--primary)" />
            <p className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">{t("community_empty_title")}</p>
            <p className="mt-2 text-[14px] text-[var(--text-secondary)]">{t("community_empty_body")}</p>
          </div>
        ) : (
          list.map((c, i) => {
            const a = announcementOf(c);
            return (
              <section
                key={c.id}
                className={cn(
                  i > 0 && "border-t-8 border-[var(--bg-secondary)]",
                  activeCommunityId === c.id && "bg-[var(--chatlist-active)]/60"
                )}
              >
                <button type="button" onClick={() => openCommunity(c.id)} className={cn(row, "py-3")}>
                  <CommunityAvatar iconUrl={c.iconUrl} size={48} />
                  <span className="truncate text-[16px] font-semibold text-[var(--text-primary)]">{c.name}</span>
                </button>
                {a && (
                  <button type="button" onClick={() => openGroup(a)} className={row}>
                    <CommunityGroupAvatar iconUrl={a.iconUrl} announcement />
                    <span className="truncate text-[16px] text-[var(--text-primary)]">{t("community_announcements")}</span>
                  </button>
                )}
                {joinedGroupsOf(c)
                  .slice(0, 2)
                  .map((g) => (
                    <button key={g.id} type="button" onClick={() => openGroup(g)} className={row}>
                      <CommunityGroupAvatar iconUrl={g.iconUrl} />
                      <span className="truncate text-[16px] text-[var(--text-primary)]">{g.name}</span>
                    </button>
                  ))}
                <button type="button" onClick={() => openCommunity(c.id)} className={row}>
                  <span className="flex w-[48px] justify-center">
                    <ArrowRight3 size={20} color="var(--text-secondary)" className="rtl:rotate-180" />
                  </span>
                  <span className="text-[15px] text-[var(--text-secondary)]">{t("community_view_all")}</span>
                </button>
              </section>
            );
          })
        )}
      </div>

      <PromptDialog
        open={joinOpen}
        title={t("community_join_with_link")}
        placeholder={t("community_paste_invite_link")}
        okLabel={t("community_join")}
        onSubmit={joinWithLink}
        onCancel={() => setJoinOpen(false)}
      />
      <CreateCommunityScreen
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(c) => {
          setCreateOpen(false);
          bump();
          openCommunity(c.id);
        }}
      />
    </aside>
  );
}
