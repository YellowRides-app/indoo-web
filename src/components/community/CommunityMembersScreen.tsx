"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ShieldCross, ShieldTick, User, UserAdd, UserRemove } from "iconsax-react";
import { useLiveQuery } from "dexie-react-hooks";
import { indooDb } from "@/db/indooDb";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";
import {
  communityError,
  communityService,
  isCommunityAdmin,
  isCommunityOwner,
  type Community,
  type CommunityMember,
} from "@/services/communityService";
import { BottomSheet, CheckboxTile, ScreenAppBar, SheetHeader } from "@/components/community/CommunityUi";
import { useT } from "@/lib/i18n";

type Action = "promote" | "demote" | "remove";

/** community_members_screen.dart: admins see and manage everyone; members only see the admins. */
export function CommunityMembersScreen({
  community,
  onBack,
  onChanged,
}: {
  community: Community;
  onBack: () => void;
  /** Refreshes the community (member count) after a change. */
  onChanged: () => void;
}) {
  const t = useT();
  const myId = useAuthStore((s) => s.user?.userId);
  const showToast = useChatStore((s) => s.showToast);
  const admin = isCommunityAdmin(community);
  const owner = isCommunityOwner(community);

  const [members, setMembers] = useState<CommunityMember[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState<CommunityMember | null>(null);
  const [adding, setAdding] = useState(false);
  const [toAdd, setToAdd] = useState<Set<string>>(new Set());
  const contacts = useLiveQuery(() => indooDb.contacts.toArray(), [], []);

  const load = useCallback(() => {
    setError(null);
    communityService
      .members(community.id, myId)
      .then(setMembers)
      .catch((e) => setError(communityError(e, t("community_load_failed"))));
  }, [community.id, myId, t]);
  useEffect(load, [load]);

  const fail = (e: unknown) => showToast(communityError(e, t("community_action_failed")));
  const refresh = () => {
    load();
    onChanged();
  };

  const roleLabel = (r: string) =>
    r === "OWNER" ? t("community_role_owner") : r === "ADMIN" ? t("community_role_admin") : "";

  const actionsFor = (m: CommunityMember) => {
    const canRemove = admin && m.role !== "OWNER" && (owner || m.role === "MEMBER");
    const list: Array<{ id: Action; label: string; Icon: typeof ShieldTick }> = [];
    if (owner && m.role === "MEMBER") list.push({ id: "promote", label: t("community_make_admin"), Icon: ShieldTick });
    if (owner && m.role === "ADMIN") list.push({ id: "demote", label: t("community_dismiss_admin"), Icon: ShieldCross });
    if (canRemove) list.push({ id: "remove", label: t("community_remove_member"), Icon: UserRemove });
    return list;
  };

  const act = async (what: Action) => {
    const m = acting;
    setActing(null);
    if (!m) return;
    try {
      if (what === "promote") await communityService.promote(community.id, m.userId);
      if (what === "demote") await communityService.demote(community.id, m.userId);
      if (what === "remove") await communityService.removeMember(community.id, m.userId);
      refresh();
    } catch (e) {
      fail(e);
    }
  };

  const memberIds = new Set((members ?? []).map((m) => m.userId));
  const candidates = (contacts ?? []).filter((c) => c.userId && !memberIds.has(c.userId));
  const tile = "flex min-h-[56px] w-full items-center gap-4 px-4 py-2 text-start";

  return (
    <div className="flex h-full flex-col bg-[var(--bg-primary)]">
      <ScreenAppBar onBack={onBack} backLabel={t("common_back", undefined, "Back")} title={t("community_members")} />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px]">
          {error ? (
            <p className="p-6 text-center text-[14px] text-[var(--text-secondary)]">{error}</p>
          ) : members === null ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
            </div>
          ) : (
            <>
              {admin ? (
                <button
                  type="button"
                  onClick={() => {
                    setToAdd(new Set());
                    setAdding(true);
                  }}
                  className={`indoo-pressable ${tile} hover:bg-[var(--chatlist-active)]`}
                >
                  <span className="flex w-[40px] justify-center">
                    <UserAdd size={24} color="var(--primary)" />
                  </span>
                  <span className="text-[16px] text-[var(--text-primary)]">{t("community_add_members")}</span>
                </button>
              ) : (
                <p className="p-4 text-[13px] text-[var(--text-secondary)]">{t("community_members_privacy_note")}</p>
              )}
              {members.map((m) => {
                const tappable = admin && !m.isMe;
                return (
                  <button
                    key={m.userId}
                    type="button"
                    disabled={!tappable}
                    onClick={() => {
                      if (actionsFor(m).length) setActing(m);
                    }}
                    className={`${tile} enabled:hover:bg-[var(--chatlist-active)]`}
                  >
                    <span className="flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)]">
                      <User size={20} color="var(--primary)" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[16px] text-[var(--text-primary)]">
                      {m.isMe ? t("common_you") : m.name}
                    </span>
                    {(m.role === "OWNER" || m.role === "ADMIN") && (
                      <span className="text-[13px] text-[var(--primary)]">{roleLabel(m.role)}</span>
                    )}
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>

      {/* Member actions sheet */}
      <BottomSheet open={!!acting} onClose={() => setActing(null)} title={acting?.name ?? ""}>
        <div className="py-2">
          {acting &&
            actionsFor(acting).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => act(id)}
                className="indoo-pressable flex min-h-[56px] w-full items-center gap-4 px-4 text-start hover:bg-[var(--chatlist-active)]"
              >
                <Icon size={24} color="var(--text-secondary)" />
                <span className="text-[16px] text-[var(--text-primary)]">{label}</span>
              </button>
            ))}
        </div>
      </BottomSheet>

      {/* Add members sheet */}
      <BottomSheet open={adding} onClose={() => setAdding(false)} title={t("community_add_members")}>
        <SheetHeader
          title={t("community_add_members")}
          actionLabel={t("community_add")}
          actionDisabled={toAdd.size === 0}
          onAction={async () => {
            const ids = [...toAdd];
            setAdding(false);
            if (!ids.length) return;
            try {
              await communityService.addMembers(community.id, ids);
              refresh();
            } catch (e) {
              fail(e);
            }
          }}
        />
        <div className="min-h-0 flex-1 overflow-y-auto">
          {candidates.map((c) => (
            <CheckboxTile
              key={c.userId}
              checked={toAdd.has(c.userId)}
              onToggle={() =>
                setToAdd((prev) => {
                  const next = new Set(prev);
                  if (next.has(c.userId)) next.delete(c.userId);
                  else next.add(c.userId);
                  return next;
                })
              }
              title={c.displayName?.trim() || c.phone || ""}
            />
          ))}
        </div>
      </BottomSheet>
    </div>
  );
}
