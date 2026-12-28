"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, CheckCircle2, Star, User } from "lucide-react";
import type { LocalMessage } from "@/db/indooDb";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { chatService } from "@/services/chatService";
import { useChatStore } from "@/store/useChatStore";
import { useAuthStore } from "@/store/useAuthStore";
import type { PollResults } from "@/types/api";

interface Voter {
  userId: string;
  name: string;
  avatarUrl?: string | null;
}
interface Option {
  id: string;
  text: string;
  votes: number;
  voters: Voter[];
}

/** poll_votes_sheet.dart PollVotesSheet */
function PollVotesSheet({
  open,
  onClose,
  question,
  options,
  totalVotes,
  creatorName,
}: {
  open: boolean;
  onClose: () => void;
  question: string;
  options: Option[];
  totalVotes: number;
  creatorName?: string;
}) {
  const t = useT();
  const winning = options.reduce((m, o) => Math.max(m, o.votes), 0);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex h-[80vh] w-full max-w-[560px] flex-col rounded-t-[32px] border-[0.5px] border-[color-mix(in_srgb,var(--text-primary)_10%,transparent)] bg-[color-mix(in_srgb,var(--bg-primary)_80%,transparent)] text-[var(--text-primary)] outline-none backdrop-blur-[10px]"
        >
          <div className="mx-auto mt-3 h-1 w-9 rounded-[2px] bg-[color-mix(in_srgb,var(--text-primary)_20%,transparent)]" />
          <div className="relative mt-3 flex h-12 items-center justify-center px-3">
            <Dialog.Close className="absolute start-3 rounded-full px-3 py-2 text-[16px] font-bold text-[var(--primary)] hover:bg-[var(--chatlist-active)]">
              {t("legal_close")}
            </Dialog.Close>
            <Dialog.Title className="text-[17px] font-bold">{t("chat_poll_votes")}</Dialog.Title>
          </div>
          <div className="h-px bg-[var(--chatlist-divider,var(--appbar-border))]" />
          <div className="flex-1 overflow-y-auto px-5 py-6">
            <p className="text-[22px] font-black tracking-[-0.8px]">{question}</p>
            {creatorName && (
              <p className="mt-2 text-[var(--text-secondary)]">{t("poll_created_by", { name: creatorName })}</p>
            )}
            <p className="mt-2 text-[var(--text-secondary)]">{t("poll_voters", { count: totalVotes })}</p>
            <div className="h-6" />
            {options.map((o) => {
              const isWinner = o.votes > 0 && o.votes === winning;
              return (
                <div
                  key={o.id}
                  className="mb-5 rounded-[16px] border"
                  style={{
                    background: isWinner ? "color-mix(in srgb, var(--primary) 8%, transparent)" : "var(--bg-secondary)",
                    borderColor: isWinner
                      ? "color-mix(in srgb, var(--primary) 30%, transparent)"
                      : "color-mix(in srgb, var(--text-primary) 5%, transparent)",
                  }}
                >
                  <div className="flex items-center p-4">
                    <p className="min-w-0 flex-1 text-[16px] font-bold" style={{ color: isWinner ? "var(--primary)" : undefined }}>
                      {o.text}
                    </p>
                    <span
                      className="inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-[14px] font-bold"
                      style={{
                        background: isWinner
                          ? "color-mix(in srgb, var(--primary) 10%, transparent)"
                          : "color-mix(in srgb, var(--text-primary) 5%, transparent)",
                        color: isWinner ? "var(--primary)" : undefined,
                      }}
                    >
                      {t("chat_votes", { votes: o.votes })}
                      {isWinner && <Star className="h-3.5 w-3.5 fill-current" />}
                    </span>
                  </div>
                  {o.voters.length > 0 && (
                    <>
                      <div className="h-px bg-[var(--chatlist-divider,var(--appbar-border))]" />
                      <div className="space-y-2 py-2">
                        {o.voters.map((v) => (
                          <div key={v.userId} className="flex items-center px-4 py-1">
                            {v.avatarUrl?.startsWith("http") ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={v.avatarUrl} alt="" className="h-7 w-7 rounded-full object-cover" />
                            ) : (
                              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--bg-primary)]">
                                <User className="h-[18px] w-[18px]" />
                              </span>
                            )}
                            <span className="ms-3 min-w-0 flex-1 truncate text-[13px] font-medium">{v.name}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** poll_bubble.dart PollBubble + live_poll_message.dart (vote, results, View votes). */
export function PollBubble({ message, isOwn }: { message: LocalMessage; isOwn: boolean }) {
  const t = useT();
  const selfId = useAuthStore((s) => s.user?.userId);
  const pollId = message.meta?.pollId;
  const pollVersion = useChatStore((s) => (pollId ? s.pollVersions[pollId] ?? 0 : 0));
  const [results, setResults] = useState<PollResults | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [voting, setVoting] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [grow, setGrow] = useState(false);

  // Ballots by the sender's client id, the same store the phone uses.
  const cid = message.clientMessageId || message.id;
  const optionTexts = message.meta?.pollOptions ?? [];
  const optionKey = optionTexts.join("\u0001");
  const loadResults = () => chatService.getPollBallots(message.conversationId, cid, optionTexts, selfId);

  useEffect(() => {
    if (!cid || optionTexts.length === 0) return;
    let alive = true;
    const load = () =>
      loadResults()
      .then((r) => {
        if (!alive) return;
        setResults(r);
        setLoadFailed(false);
      })
      .catch(() => alive && setLoadFailed(true));
    load();
    // Votes arrive by polling, like the phone (every 4 s while visible).
    const timer = setInterval(load, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [message.conversationId, cid, optionKey, selfId, pollVersion]);

  useEffect(() => {
    const id = requestAnimationFrame(() => setGrow(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const allowMultiple = Boolean(message.meta?.allowMultipleAnswers);
  const question = results?.question || message.meta?.pollQuestion || t("chat_poll");
  const options: Option[] =
    results?.options && results.options.length > 0
      ? results.options.map((o) => ({
          id: o.id,
          text: o.text,
          votes: o.voteCount,
          voters: (o.voters ?? []).map((v) => ({
            userId: v.userId,
            name: v.userId === selfId ? t("common_you") : v.displayName || t("common_unknown"),
            avatarUrl: v.avatarUrl,
          })),
        }))
      : (message.meta?.pollOptions ?? []).map((text, i) => ({ id: `opt-${i}`, text, votes: 0, voters: [] }));
  const total = results?.totalVotes ?? 0;
  const myVote = results?.myVote ?? [];
  const creator = isOwn ? t("common_you") : message.senderName || undefined;

  const vote = async (optionId: string) => {
    if (!cid || voting || results?.isClosed || optionId.startsWith("opt-")) return;
    const selected = new Set(myVote);
    const remove = selected.has(optionId);
    if (!allowMultiple) selected.clear();
    if (remove) selected.delete(optionId);
    else selected.add(optionId);
    setVoting(true);
    try {
      await chatService.votePollBallot(message.conversationId, cid, [...selected]);
      setResults(await loadResults());
      setLoadFailed(false);
    } catch {
      useChatStore.getState().showToast(t("chat_vote_could_not_be_saved"));
    } finally {
      setVoting(false);
    }
  };

  const secondary = "color-mix(in srgb, currentColor 60%, transparent)";
  const accent = isOwn ? "currentColor" : "var(--primary)";

  return (
    <div className="w-[270px] max-w-full">
      {creator && (
        <p className="mb-2 text-[12px]" style={{ color: secondary }}>
          {t("poll_created_by", { name: creator })}
        </p>
      )}
      <p className="text-[16px] font-bold leading-snug">{question}</p>
      <div className="mt-1 flex items-center gap-1 text-[12px]" style={{ color: secondary }}>
        <CheckCircle2 className="h-3.5 w-3.5" />
        <span>
          {allowMultiple
            ? t("web_poll_select_one_or_more", undefined, "Select one or more")
            : t("web_poll_select_one", undefined, "Select one")}
        </span>
      </div>
      <div className="h-2" />
      {options.map((o) => {
        const pct = total === 0 ? 0 : Math.min(1, Math.max(0, o.votes / total));
        const isVoted = myVote.includes(o.id);
        const isWinner = o.votes > 0 && options.every((other) => o.votes >= other.votes);
        return (
          <button
            key={o.id}
            type="button"
            disabled={voting}
            onClick={(e) => {
              e.stopPropagation();
              void vote(o.id);
            }}
            className="flex w-full items-start px-1 py-1.5 text-start"
          >
            <span
              className={cn(
                "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center border-2",
                allowMultiple ? "rounded-[5px]" : "rounded-full"
              )}
              style={{
                borderColor: isVoted ? accent : "color-mix(in srgb, currentColor 24%, transparent)",
                background: isVoted ? accent : "transparent",
              }}
            >
              {isVoted && (
                <Check
                  className="h-3.5 w-3.5"
                  strokeWidth={3}
                  style={{ color: isOwn ? "var(--bubble-out-bg)" : "var(--on-primary)" }}
                />
              )}
            </span>
            <span className="ms-3 min-w-0 flex-1">
              <span className="flex items-center">
                <span className={cn("min-w-0 flex-1 text-[15px]", isWinner ? "font-semibold" : "font-normal")}>{o.text}</span>
                {o.votes > 0 && (
                  <>
                    {o.voters.some((v) => v.avatarUrl) && (
                      <span className="relative me-2 flex h-[18px]">
                        {o.voters
                          .filter((v) => v.avatarUrl)
                          .slice(0, 3)
                          .map((v, i) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={v.userId}
                              src={v.avatarUrl!}
                              alt=""
                              className="h-[18px] w-[18px] rounded-full border object-cover"
                              style={{
                                marginInlineStart: i === 0 ? 0 : -6,
                                borderColor: isOwn ? "var(--bubble-out-bg)" : "var(--bubble-in-bg)",
                              }}
                            />
                          ))}
                      </span>
                    )}
                    <span className="text-[12px] font-bold" style={{ color: isWinner ? accent : undefined }}>
                      {t("chat_votes_2", { votes: o.votes })}
                    </span>
                  </>
                )}
              </span>
              <span
                className="mt-1.5 block h-[5px] w-full overflow-hidden rounded-[10px]"
                style={{ background: "color-mix(in srgb, currentColor 5%, transparent)" }}
              >
                <span
                  className="block h-full rounded-[10px] transition-[width] duration-1000 ease-[cubic-bezier(0.165,0.84,0.44,1)]"
                  style={{
                    width: `${(grow ? pct : 0) * 100}%`,
                    background: isWinner ? accent : "color-mix(in srgb, currentColor 20%, transparent)",
                  }}
                />
              </span>
            </span>
          </button>
        );
      })}
      <div className="h-1" />
      {loadFailed && (
        <p className="py-1.5 text-[12px]" style={{ color: secondary }}>
          {t("web_poll_results_refresh_failed", undefined, "Results could not refresh. Check your connection.")}
        </p>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setSheetOpen(true);
        }}
        className="w-full border-t py-1.5 text-center text-[13px] font-semibold"
        style={{ borderColor: "color-mix(in srgb, currentColor 10%, transparent)", color: accent }}
      >
        {`${t("chat_view_votes")} · ${total}`}
      </button>
      {sheetOpen && (
        <PollVotesSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          question={question}
          options={options}
          totalVotes={total}
          creatorName={creator}
        />
      )}
    </div>
  );
}
