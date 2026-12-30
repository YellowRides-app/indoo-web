"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { People } from "iconsax-react";
import { useChatStore } from "@/store/useChatStore";
import { communityError, communityService, type Community } from "@/services/communityService";
import { CommunityAvatar, CommunityGroupAvatar } from "@/components/community/CommunityAvatars";
import { BottomSheet, CheckboxTile, LabeledField, ScreenAppBar, SheetHeader } from "@/components/community/CommunityUi";
import { useT } from "@/lib/i18n";

type GroupChat = { conversationId: string; title: string };

function toggled(set: Set<string>, id: string) {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/**
 * create_community_screen.dart: a full screen pushed over the app. Name,
 * description and existing groups to bring in; the check FAB creates it.
 */
export function CreateCommunityScreen({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (c: Community) => void;
}) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [groups, setGroups] = useState<GroupChat[]>([]);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setSelected(new Set());
    setCreating(false);
    setGroups([]);
    communityService.myGroupChats().then(setGroups).catch(() => setGroups([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !creating) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, creating, onClose]);

  if (!open) return null;

  const create = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      showToast(t("community_name_required"));
      return;
    }
    setCreating(true);
    try {
      onCreated(await communityService.create(trimmed, description, [...selected]));
    } catch (e) {
      setCreating(false);
      showToast(communityError(e, t("community_create_failed")));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("community_new")}
      className="fixed inset-0 z-50 flex flex-col bg-[var(--bg-primary)] text-[var(--text-primary)]"
    >
      <ScreenAppBar onBack={onClose} backLabel={t("common_back", undefined, "Back")} title={t("community_new")} />
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] px-4 py-4">
          <div className="flex justify-center">
            <CommunityAvatar size={80} />
          </div>
          <p className="mt-4 text-center text-[14px] text-[var(--text-secondary)]">{t("community_create_intro")}</p>
          <div className="mt-6">
            <LabeledField
              label={t("community_name")}
              value={name}
              onChange={setName}
              maxLength={100}
              disabled={creating}
            />
            <LabeledField
              label={t("community_description")}
              hint={t("community_description_hint")}
              value={description}
              onChange={setDescription}
              maxLength={2048}
              multiline
              minRows={2}
              maxRows={5}
              disabled={creating}
            />
          </div>
          <p className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">
            {t("community_add_existing_groups")}
          </p>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{t("community_add_existing_groups_hint")}</p>
          {groups.length > 0 && (
            <div className="-mx-4">
              {groups.map((g) => (
                <CheckboxTile
                  key={g.conversationId}
                  checked={selected.has(g.conversationId)}
                  disabled={creating}
                  onToggle={() => setSelected((prev) => toggled(prev, g.conversationId))}
                  leading={<CommunityGroupAvatar />}
                  title={g.title}
                />
              ))}
            </div>
          )}
          <div className="h-[80px]" />
        </div>
      </div>
      <button
        type="button"
        onClick={create}
        disabled={creating || !name.trim()}
        aria-label={t("community_create")}
        className="indoo-pressable fixed bottom-6 end-6 flex h-[56px] w-[56px] items-center justify-center rounded-[16px] bg-[var(--primary)] shadow-[var(--shadow-modal)] disabled:opacity-45"
      >
        {creating ? (
          <Loader2 className="h-5 w-5 animate-spin text-white" />
        ) : (
          <Check className="h-6 w-6 text-white" />
        )}
      </button>
    </div>
  );
}

/** pickGroupsToLink: bottom sheet of my group chats not in a community yet. */
export function GroupsToLinkSheet({
  open,
  exclude,
  onClose,
  onPicked,
}: {
  open: boolean;
  exclude: Set<string>;
  onClose: () => void;
  onPicked: (ids: string[]) => void;
}) {
  const t = useT();
  const [groups, setGroups] = useState<GroupChat[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setSelected(new Set());
    setGroups(null);
    communityService
      .myGroupChats()
      .then((list) => setGroups(list.filter((g) => !exclude.has(g.conversationId))))
      .catch(() => setGroups([]));
    // `exclude` is rebuilt on every render; the list only needs loading on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <BottomSheet open={open && groups !== null} onClose={onClose} title={t("community_add_existing_groups")}>
      <SheetHeader
        title={t("community_add_existing_groups")}
        actionLabel={t("community_add")}
        actionDisabled={selected.size === 0}
        onAction={() => onPicked([...selected])}
      />
      {groups?.length === 0 && (
        <p className="p-6 text-center text-[14px] text-[var(--text-secondary)]">{t("community_no_groups_to_add")}</p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {(groups ?? []).map((g) => (
          <CheckboxTile
            key={g.conversationId}
            checked={selected.has(g.conversationId)}
            onToggle={() => setSelected((prev) => toggled(prev, g.conversationId))}
            leading={<People size={24} color="var(--primary)" />}
            title={g.title}
          />
        ))}
      </div>
    </BottomSheet>
  );
}
