"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, CheckCheck, Loader2 } from "lucide-react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { apiRequest, ApiError, isDevLocalSession } from "@/services/apiClient";
import { getDevContactsList } from "@/services/devLocalData";
import { userService } from "@/services/userService";
import { useT } from "@/lib/i18n";
import { InfoScreen, mediaTimeLabel } from "@/components/chat/info/InfoUi";
import { MessagePreviewCard } from "@/components/chat/MessageActionsSheet";

/** message_info_screen.dart MessageReceipt: 0 = sent, 1 = delivered, 2 = read. */
interface Receipt {
  userId: string;
  status: number;
  at: number | null;
  name?: string;
  photoUrl?: string | null;
}

/** GET /messages/receipts?clientMessageId=…, names from contacts (then the profile). Read first, newest first. */
async function loadReceipts(clientMessageId: string, createdAt = Date.now(), conversationId?: string): Promise<Receipt[]> {
  if (isDevLocalSession()) {
    const chat = conversationId ? await indooDb.chats.get(conversationId).catch(() => undefined) : undefined;
    if (chat?.kind === "direct" && chat.peerUserId) {
      return [
        {
          userId: chat.peerUserId,
          status: 2,
          at: createdAt + 1200,
          name: chat.title,
          photoUrl: chat.avatarUrl ?? null,
        },
      ];
    }
    const contacts = await getDevContactsList();
    return contacts.slice(0, 2).map((c, idx) => ({
      userId: c.userId,
      status: idx === 0 ? 2 : 1,
      at: createdAt + (idx + 1) * 1500,
      name: c.displayName,
      photoUrl: c.avatarUrl,
    }));
  }
  const res = await apiRequest<{ receipts?: Array<{ userId: string; status?: number; updatedAt?: number | null }> }>(
    `/messages/receipts?clientMessageId=${encodeURIComponent(clientMessageId)}`,
    { method: "GET" }
  );
  const out: Receipt[] = [];
  for (const r of res?.receipts ?? []) {
    const id = String(r.userId);
    const c = await indooDb.contacts.get(id).catch(() => undefined);
    let name = c?.displayName?.trim() || c?.phone || undefined;
    let photoUrl = c?.avatarUrl ?? null;
    if (!name) {
      const p = await userService.getUserById(id).catch(() => null);
      name = p?.displayName?.trim() || p?.phone || undefined;
      photoUrl = p?.avatarThumbnailUrl || p?.avatarUrl || photoUrl;
    }
    out.push({ userId: id, status: r.status ?? 0, at: typeof r.updatedAt === "number" ? r.updatedAt : null, name, photoUrl });
  }
  return out.sort((a, b) => b.status - a.status || (b.at ?? 0) - (a.at ?? 0));
}

function Avatar({ name, photoUrl }: { name: string; photoUrl?: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[15px] font-bold text-[var(--primary)]">
      {photoUrl?.startsWith("http") && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt="" onError={() => setFailed(true)} className="h-full w-full object-cover" />
      ) : (
        (name ? [...name][0] : "?").toUpperCase()
      )}
    </span>
  );
}

/** message_info_screen.dart MessageInfoScreen (opened from the actions sheet's Info). */
function MessageInfoScreen({ message, onBack }: { message: LocalMessage; onBack: () => void }) {
  const t = useT();
  const clientMessageId = message.clientMessageId || message.id;
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "data"; list: Receipt[] } | { kind: "error"; notFound: boolean }
  >({ kind: "loading" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setState((s) => (s.kind === "data" ? s : { kind: "loading" }));
    loadReceipts(clientMessageId, message.createdAt, message.conversationId)
      .then((list) => alive && setState({ kind: "data", list }))
      .catch((e) => alive && setState({ kind: "error", notFound: e instanceof ApiError && e.status === 404 }));
    return () => {
      alive = false;
    };
    // Re-fetch when the ticks on this message change.
  }, [clientMessageId, message.status, reload]);

  const labels = { today: t("common_today"), yesterday: t("common_yesterday") };
  const clean = (v?: string | null) => {
    const s = (v ?? "").trim();
    return s.startsWith("[") && s.endsWith("]") ? "" : s;
  };

  const section = (title: string, icon: ReactNode, people: Receipt[]) => (
    <div className="mt-4 rounded-[16px] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)]">
      <div className="flex items-center px-4 pb-1 pt-3">
        {icon}
        <span className="ms-2 text-[13px] font-semibold text-[var(--text-secondary)]">{title}</span>
        <span className="ms-auto text-[13px] text-[var(--text-tertiary)]">{people.length}</span>
      </div>
      {people.length === 0 && <p className="px-4 pb-4 pt-2 text-[var(--text-tertiary)]">{t("message_info_none")}</p>}
      {people.map((p) => (
        <div key={p.userId} className="flex min-h-[56px] items-center gap-4 px-4 py-2">
          <Avatar name={p.name ?? "?"} photoUrl={p.photoUrl} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[16px] text-[var(--text-primary)]">{p.name ?? t("common_unknown")}</p>
            {p.at != null && p.status !== 0 && (
              <p className="text-[12.5px] text-[var(--text-tertiary)]">{mediaTimeLabel(p.at, labels)}</p>
            )}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <InfoScreen title={t("message_info_title")} onBack={onBack} centerTitle={false}>
      <div className="p-4">
        <div className="rounded-[16px] bg-[color-mix(in_srgb,var(--bg-secondary)_50%,transparent)] p-4">
          <MessagePreviewCard message={message} isOwn text={clean(message.decodedText)} />
        </div>
        {state.kind === "loading" && (
          <div className="flex justify-center p-8">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
          </div>
        )}
        {state.kind === "error" && (
          <div className="flex flex-col items-center p-6">
            <p className="text-center text-[var(--text-secondary)]">
              {state.notFound ? t("message_info_not_on_server") : t("message_info_load_failed")}
            </p>
            <button
              type="button"
              onClick={() => {
                setState({ kind: "loading" });
                setReload((n) => n + 1);
              }}
              className="mt-3 rounded-full px-3 py-2 text-[14px] font-medium text-[var(--primary)] hover:bg-[var(--chatlist-active)]"
            >
              {t("message_info_retry")}
            </button>
          </div>
        )}
        {state.kind === "data" && (
          <>
            {section(
              t("message_info_read_by"),
              <CheckCheck className="h-[18px] w-[18px] text-[var(--primary)]" />,
              state.list.filter((r) => r.status >= 2)
            )}
            {section(
              t("message_info_delivered_to"),
              <CheckCheck className="h-[18px] w-[18px] text-[var(--text-tertiary)]" />,
              state.list.filter((r) => r.status === 1)
            )}
            {state.list.some((r) => r.status <= 0) &&
              section(
                t("message_info_waiting"),
                <Check className="h-[18px] w-[18px] text-[var(--text-tertiary)]" />,
                state.list.filter((r) => r.status <= 0)
              )}
          </>
        )}
      </div>
    </InfoScreen>
  );
}

/** Kept as MessageInfoModal for ChatWindow; shown as a pushed screen like the chat info panel. */
export function MessageInfoModal({ message, onClose }: { message: LocalMessage | null; onClose: () => void }) {
  return (
    <AnimatePresence>
      {message && (
        <>
          <motion.div
            key="msginfo-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 hidden bg-black/45 min-[600px]:block"
          />
          <motion.aside
            key="msginfo-panel"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className="fixed right-0 top-0 z-50 flex h-dvh w-full flex-col overflow-hidden bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-[var(--shadow-modal)] min-[600px]:w-[min(420px,88vw)] min-[600px]:border-l min-[600px]:border-[var(--appbar-border)]"
          >
            <MessageInfoScreen message={message} onBack={onClose} />
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
