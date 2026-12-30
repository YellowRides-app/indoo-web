"use client";

/** group_admin_sheets.dart + exit_group_dialog.dart + the add-members sheet. */

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Copy, RefreshCw } from "lucide-react";
import { indooDb } from "@/db/indooDb";
import { apiRequest, isDevLocalSession } from "@/services/apiClient";
import { chatService } from "@/services/chatService";
import { communityService, announcementOf, type Community } from "@/services/communityService";
import { useT } from "@/lib/i18n";
import { CheckboxRow, FilledButton, InfoSheet, SheetRow, Switch, serverMessage, toast } from "./InfoUi";

const INVITE_BASE = "https://indoochat.com";

type GroupRaw = Record<string, unknown>;

export async function fetchGroupRaw(groupId: string): Promise<GroupRaw> {
  if (isDevLocalSession()) {
    const details = await chatService.getGroupDetails(groupId);
    return details ? (details as unknown as GroupRaw) : {};
  }
  const res = await apiRequest<unknown>(`/groups/${encodeURIComponent(groupId)}`, { method: "GET" });
  return res && typeof res === "object" ? (res as GroupRaw) : {};
}

// ── Group settings (admins) ───────────────────────────────────────────────

export function GroupSettingsSheet({ groupId, open, onClose }: { groupId: string; open: boolean; onClose: () => void }) {
  const t = useT();
  const [editAdmins, setEditAdmins] = useState(false);
  const [sendAdmins, setSendAdmins] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLoaded(false);
    fetchGroupRaw(groupId)
      .then((g) => {
        setEditAdmins(g.onlyAdminsCanEditInfo === true);
        setSendAdmins(g.onlyAdminsCanSend === true);
        setLoaded(true);
      })
      .catch((e) => {
        toast(serverMessage(e, t("group_settings_failed")));
        onClose();
      });
    // Only when it opens (onClose / t change identity on every parent render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, groupId]);

  const save = async (field: "onlyAdminsCanEditInfo" | "onlyAdminsCanSend", value: boolean) => {
    const apply = field === "onlyAdminsCanSend" ? setSendAdmins : setEditAdmins;
    const previous = field === "onlyAdminsCanSend" ? sendAdmins : editAdmins;
    apply(value);
    try {
      await chatService.updateGroup(groupId, { [field]: value });
    } catch (e) {
      apply(previous);
      toast(serverMessage(e, t("group_settings_failed")));
    }
  };

  return (
    <InfoSheet open={open && loaded} onClose={onClose} title={t("group_settings")}>
      <SheetRow
        label={t("group_settings_edit_info")}
        subtitle={t("group_settings_edit_info_hint")}
        trailing={<Switch label={t("group_settings_edit_info")} checked={editAdmins} onChange={(v) => save("onlyAdminsCanEditInfo", v)} />}
      />
      <SheetRow
        label={t("group_settings_send")}
        subtitle={t("group_settings_send_hint")}
        trailing={<Switch label={t("group_settings_send")} checked={sendAdmins} onChange={(v) => save("onlyAdminsCanSend", v)} />}
      />
    </InfoSheet>
  );
}

// ── Invite via link (admins) ──────────────────────────────────────────────

export function InviteLinkSheet({ groupId, open, onClose }: { groupId: string; open: boolean; onClose: () => void }) {
  const t = useT();
  const [link, setLink] = useState<string | null>(null);

  const create = async (): Promise<string> => {
    const res = await apiRequest<Record<string, unknown>>(`/groups/${encodeURIComponent(groupId)}/invite-link`, {
      method: "POST",
      body: { baseUrl: INVITE_BASE },
    });
    const url = res?.inviteUrl ?? res?.inviteLink;
    if (typeof url === "string" && url) return url;
    return typeof res?.token === "string" ? `${INVITE_BASE}/invite/${res.token}` : "";
  };

  useEffect(() => {
    if (!open) {
      setLink(null);
      return;
    }
    (async () => {
      try {
        const g = await fetchGroupRaw(groupId);
        const token = typeof g.inviteLinkToken === "string" ? g.inviteLinkToken : "";
        setLink(token && g.inviteLinkEnabled !== false ? `${INVITE_BASE}/invite/${token}` : await create());
      } catch (e) {
        toast(serverMessage(e, t("group_invite_failed")));
        onClose();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, groupId]);

  return (
    <InfoSheet open={open && link !== null} onClose={onClose} title={t("group_invite_via_link")}>
      <div className="px-4 pb-4">
        <p className="text-[14px] text-[var(--text-secondary)]">{t("group_invite_hint")}</p>
        <p className="mt-3 select-text break-all text-[15px] font-semibold text-[var(--primary)]">{link}</p>
        <div className="mt-2">
          <button
            type="button"
            onClick={async () => {
              if (!link) return;
              await navigator.clipboard?.writeText(link).catch(() => undefined);
              toast(t("group_invite_copied"));
            }}
            className="flex w-full items-center gap-4 py-3 text-left text-[15px] text-[var(--text-primary)]"
          >
            <Copy className="h-5 w-5" />
            {t("group_invite_copy")}
          </button>
          <button
            type="button"
            onClick={async () => {
              try {
                // Reset = revoke the old token, then mint a new one.
                await chatService.revokeGroupInviteLink(groupId).catch(() => undefined);
                setLink(await create());
              } catch (e) {
                toast(serverMessage(e, t("group_invite_failed")));
              }
            }}
            className="flex w-full items-start gap-4 py-3 text-left"
          >
            <RefreshCw className="mt-0.5 h-5 w-5 text-[var(--error)]" />
            <span>
              <span className="block text-[15px] text-[var(--error)]">{t("group_invite_reset")}</span>
              <span className="mt-0.5 block text-[13px] text-[var(--text-secondary)]">{t("group_invite_reset_hint")}</span>
            </span>
          </button>
        </div>
      </div>
    </InfoSheet>
  );
}

// ── Add members ───────────────────────────────────────────────────────────

export function AddMembersSheet({
  groupId,
  existingIds,
  open,
  onClose,
  onAdded,
}: {
  groupId: string;
  existingIds: string[];
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
}) {
  const t = useT();
  const contacts = useLiveQuery(() => indooDb.contacts.toArray(), [], []);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (open) setSelected(new Set());
  }, [open]);

  const candidates = (contacts ?? [])
    .filter((c) => !existingIds.includes(c.userId))
    .map((c) => ({ id: c.userId, name: c.displayName?.trim() || c.phone || c.userId }));

  const add = async () => {
    const picked = [...selected];
    onClose();
    if (picked.length === 0) return;
    try {
      await chatService.addGroupMembers(groupId, picked);
      onAdded();
      toast(t("group_members_added", { count: picked.length }));
    } catch {
      toast(t("group_add_members_failed"));
    }
  };

  return (
    <InfoSheet
      open={open}
      onClose={onClose}
      tall
      title={t("group_add_members")}
      headerTrailing={
        <FilledButton onClick={add} disabled={selected.size === 0}>
          {t("group_add_members_confirm", { count: selected.size })}
        </FilledButton>
      }
    >
      {candidates.length === 0 ? (
        <p className="flex h-full items-center justify-center p-8 text-center text-[15px] text-[var(--text-secondary)]">
          {t("group_add_members_none")}
        </p>
      ) : (
        candidates.map((c) => (
          <CheckboxRow
            key={c.id}
            leading
            title={c.name}
            checked={selected.has(c.id)}
            onChange={(v) =>
              setSelected((s) => {
                const next = new Set(s);
                if (v) next.add(c.id);
                else next.delete(c.id);
                return next;
              })
            }
          />
        ))
      )}
    </InfoSheet>
  );
}

// ── Exit group ────────────────────────────────────────────────────────────

/** The community whose announcement group is [conversationId], if any. */
export async function announcementCommunityOf(conversationId: string): Promise<Community | null> {
  try {
    const list = await communityService.list();
    return list.find((c) => announcementOf(c)?.conversationId === conversationId) ?? null;
  } catch {
    return null;
  }
}

export type ExitPlan =
  | { kind: "community"; community: Community; owner: boolean }
  | { kind: "exit" }
  | { kind: "deleteOnly" };

/** Works out which confirmation confirmExitGroup shows. */
export async function planExitGroup(conversationId: string, selfId?: string): Promise<ExitPlan> {
  const community = await announcementCommunityOf(conversationId);
  if (community) return { kind: "community", community, owner: community.myRole === "OWNER" };
  let stillMember = true;
  try {
    const members = await chatService.getGroupMembers(conversationId);
    if (members.length > 0) stillMember = members.some((m) => m.userId === selfId);
  } catch {
    stillMember = true;
  }
  return stillMember ? { kind: "exit" } : { kind: "deleteOnly" };
}

export async function runExitPlan(plan: ExitPlan, conversationId: string) {
  if (plan.kind === "community") {
    if (plan.owner) await communityService.deactivate(plan.community.id);
    else await communityService.leave(plan.community.id);
    return;
  }
  if (plan.kind === "exit") {
    await chatService.leaveGroup(conversationId);
    return;
  }
  await chatService.deleteChat(conversationId);
}
