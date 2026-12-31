"use client";

import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Copy, Check, MessageSquare, QrCode, RefreshCw, Share2 } from "lucide-react";
import { Avatar } from "@/components/common/Avatar";
import { AppDialog, ConfirmDialog, DialogActions, DialogButton } from "@/components/common/Dialogs";
import { AppLimits } from "@/lib/limits";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { chatService } from "@/services/chatService";
import { setChatDraft } from "@/services/chatDrafts";
import { extractProfileQrCode, userService, type ProfileQr, type ScannedProfile } from "@/services/userService";
import { useAuthStore } from "@/store/useAuthStore";
import { useChatStore } from "@/store/useChatStore";

interface ProfileQrDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: "mine" | "scan";
}

export function ProfileQrDialog({ open, onOpenChange, initialTab = "mine" }: ProfileQrDialogProps) {
  const t = useT();
  const me = useAuthStore((s) => s.user);
  const showToast = useChatStore((s) => s.showToast);
  const setActiveChatId = useChatStore((s) => s.setActiveChatId);
  const setActiveNavTab = useChatStore((s) => s.setActiveNavTab);

  const [tab, setTab] = useState<"mine" | "scan">(initialTab);
  const [qr, setQr] = useState<ProfileQr | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageDraft, setMessageDraft] = useState("");
  const [savingMsg, setSavingMsg] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [scanInput, setScanInput] = useState("");
  const [scanLoading, setScanLoading] = useState(false);
  const [scanResult, setScanResult] = useState<ScannedProfile | null>(null);
  const [startingChat, setStartingChat] = useState(false);

  const loadQr = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const data = await userService.getMyQr();
      setQr(data);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setScanInput("");
    setScanResult(null);
    setCopied(false);
    void loadQr();
  }, [open, initialTab, loadQr]);

  const handleCopy = async () => {
    if (!qr?.link) return;
    try {
      await navigator.clipboard.writeText(qr.link);
      setCopied(true);
      showToast(t("chat_link_copied", undefined, "Copied"));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast(t("status_could_not_send_try_again"));
    }
  };

  const handleShare = async () => {
    if (!qr?.link) return;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: me?.displayName || "IndooChat",
          text: qr.link,
          url: qr.link,
        });
        return;
      } catch {}
    }
    await handleCopy();
  };

  const handleSaveMessage = async () => {
    if (savingMsg) return;
    setSavingMsg(true);
    try {
      const updated = await userService.setMyQrMessage(messageDraft.trim());
      setQr(updated);
      setMessageOpen(false);
    } catch {
      showToast(t("qr_load_failed"));
    } finally {
      setSavingMsg(false);
    }
  };

  const handleResetQr = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      const updated = await userService.resetMyQr();
      setQr(updated);
      setResetConfirmOpen(false);
      showToast(t("qr_reset_done"));
    } catch {
      showToast(t("qr_load_failed"));
    } finally {
      setResetting(false);
    }
  };

  const handleLookup = async (raw: string) => {
    const code = extractProfileQrCode(raw);
    if (!code) {
      showToast(t("qr_invalid"));
      return;
    }
    setScanLoading(true);
    setScanResult(null);
    try {
      const result = await userService.openProfileQr(code);
      if (result.isMe) {
        showToast(t("qr_own"));
      }
      setScanResult(result);
    } catch {
      showToast(t("qr_invalid"));
    } finally {
      setScanLoading(false);
    }
  };

  const handleMessageScanned = async () => {
    if (!scanResult || scanResult.isMe || startingChat) return;
    setStartingChat(true);
    try {
      const chat = await chatService.createDirectConversation(scanResult.user.userId);
      if (scanResult.message?.trim()) {
        setChatDraft(chat.id, scanResult.message.trim());
      }
      setActiveNavTab("chats");
      setActiveChatId(chat.id);
      onOpenChange(false);
    } catch {
      showToast(t("qr_load_failed"));
    } finally {
      setStartingChat(false);
    }
  };

  const name = me?.displayName?.trim() || "IndooChat";

  return (
    <>
      <AppDialog
        open={open}
        onOpenChange={onOpenChange}
        title={t("qr_title")}
        className="max-w-[440px]"
      >
        <div className="mt-2">
          {/* Mode Tabs: My Code | Open Link / Code */}
          <div className="mx-auto mb-4 flex max-w-[300px] rounded-full bg-[var(--bg-secondary)] p-1">
            <button
              type="button"
              onClick={() => setTab("mine")}
              className={cn(
                "flex-1 rounded-full py-1.5 text-[13px] font-semibold transition",
                tab === "mine"
                  ? "bg-[var(--bg-primary)] text-[var(--primary)] shadow-sm"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              {t("qr_my_code")}
            </button>
            <button
              type="button"
              onClick={() => setTab("scan")}
              className={cn(
                "flex-1 rounded-full py-1.5 text-[13px] font-semibold transition",
                tab === "scan"
                  ? "bg-[var(--bg-primary)] text-[var(--primary)] shadow-sm"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              )}
            >
              {t("qr_scan_code")}
            </button>
          </div>

          {tab === "mine" ? (
            loading ? (
              <div className="flex h-[280px] items-center justify-center">
                <span className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--primary)] border-t-transparent" />
              </div>
            ) : error || !qr ? (
              <div className="flex h-[260px] flex-col items-center justify-center gap-3 text-center">
                <p className="text-[14px] text-[var(--text-secondary)]">{t("qr_load_failed")}</p>
                <button
                  type="button"
                  onClick={() => void loadQr()}
                  className="indoo-pressable rounded-full bg-[var(--primary)] px-4 py-2 text-[13px] font-semibold text-white"
                >
                  {t("msg_try_again", undefined, "Try Again")}
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center">
                {/* Dark-on-white scannable QR card (profile_qr_screen.dart) */}
                <div className="w-full max-w-[300px] rounded-[24px] bg-white p-6 text-center shadow-[0_12px_36px_rgba(0,0,0,0.12)]">
                  <div className="flex flex-col items-center">
                    <Avatar src={me?.avatarUrl || me?.avatarThumbnailUrl} name={name} size="lg" />
                    <p className="mt-2.5 truncate text-[18px] font-bold text-[#0F172A]">{name}</p>
                    <p className="text-[12px] font-medium text-[#64748B]">{t("qr_contact_label")}</p>
                  </div>
                  <div className="mt-4 inline-flex rounded-[14px] bg-white p-2.5 ring-1 ring-slate-200">
                    <QRCodeSVG
                      value={qr.link}
                      size={188}
                      bgColor="#FFFFFF"
                      fgColor="#0A0F14"
                      level="M"
                    />
                  </div>
                  {qr.message && (
                    <p className="mt-3 line-clamp-2 text-[12px] font-medium text-[#334155]">
                      “{qr.message}”
                    </p>
                  )}
                </div>

                <p className="mt-3 max-w-[320px] text-center text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                  {t("qr_private_note")}
                </p>

                <div className="mt-4 flex w-full gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleShare()}
                    className="indoo-pressable flex flex-1 items-center justify-center gap-1.5 rounded-[14px] bg-[var(--primary)] px-3 py-2.5 text-[13.5px] font-semibold text-white hover:opacity-95"
                  >
                    <Share2 className="h-4 w-4" />
                    {t("qr_share_profile")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="indoo-pressable flex flex-1 items-center justify-center gap-1.5 rounded-[14px] border border-[var(--appbar-border)] px-3 py-2.5 text-[13.5px] font-semibold text-[var(--text-primary)] hover:bg-[var(--chatlist-active)]"
                  >
                    {copied ? <Check className="h-4 w-4 text-[var(--primary)]" /> : <Copy className="h-4 w-4" />}
                    {copied ? t("chat_link_copied", undefined, "Copied") : t("chat_link_copy", undefined, "Copy link")}
                  </button>
                </div>

                <div className="mt-3 w-full overflow-hidden rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)]">
                  <button
                    type="button"
                    onClick={() => {
                      setMessageDraft(qr.message ?? "");
                      setMessageOpen(true);
                    }}
                    className="indoo-pressable flex w-full items-center justify-between gap-3 px-4 py-3 text-start hover:bg-[var(--chatlist-active)]"
                  >
                    <span className="flex items-center gap-2.5 text-[13.5px] font-medium text-[var(--text-primary)]">
                      <MessageSquare className="h-4 w-4 text-[var(--primary)]" />
                      {t("qr_message_title")}
                    </span>
                    <span className="max-w-[150px] truncate text-[12px] text-[var(--text-secondary)]">
                      {qr.message || t("web_optional", undefined, "Optional")}
                    </span>
                  </button>
                  <div className="h-px bg-[var(--appbar-border)]" />
                  <button
                    type="button"
                    onClick={() => setResetConfirmOpen(true)}
                    className="indoo-pressable flex w-full items-center gap-2.5 px-4 py-3 text-start text-[13.5px] font-medium text-rose-500 hover:bg-rose-500/10"
                  >
                    <RefreshCw className="h-4 w-4" />
                    {t("qr_reset")}
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="space-y-4">
              <div className="rounded-[16px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-4">
                <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                  {t("web_qr_paste_link", undefined, "Paste IndooChat QR link or code")}
                </p>
                <div className="mt-2.5 flex gap-2">
                  <input
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && void handleLookup(scanInput)}
                    placeholder="https://indoochat.com/qr/..."
                    className="min-w-0 flex-1 rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3 py-2 text-[13.5px] text-[var(--text-primary)] outline-none focus:border-[var(--primary)]"
                  />
                  <button
                    type="button"
                    disabled={scanLoading || !scanInput.trim()}
                    onClick={() => void handleLookup(scanInput)}
                    className="indoo-pressable inline-flex items-center gap-1.5 rounded-[12px] bg-[var(--primary)] px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50"
                  >
                    <QrCode className="h-4 w-4" />
                    {scanLoading ? "..." : t("web_open", undefined, "Open")}
                  </button>
                </div>
              </div>

              {scanResult && (
                <div className="rounded-[18px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] p-4">
                  <div className="flex items-center gap-3">
                    <Avatar
                      src={scanResult.user.avatarUrl || scanResult.user.avatarThumbnailUrl}
                      name={scanResult.user.displayName}
                      size="lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[16px] font-bold text-[var(--text-primary)]">
                        {scanResult.user.displayName}
                      </p>
                      {scanResult.user.about && (
                        <p className="truncate text-[12.5px] text-[var(--text-secondary)]">
                          {scanResult.user.about}
                        </p>
                      )}
                    </div>
                  </div>
                  {scanResult.message && (
                    <div className="mt-3 rounded-[12px] bg-[var(--bg-primary)] px-3 py-2 text-[13px] text-[var(--text-primary)]">
                      {scanResult.message}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={scanResult.isMe || startingChat}
                    onClick={() => void handleMessageScanned()}
                    className="indoo-pressable mt-3.5 w-full rounded-[12px] bg-[var(--primary)] py-2.5 text-[14px] font-semibold text-white disabled:opacity-50"
                  >
                    {scanResult.isMe
                      ? t("qr_own")
                      : startingChat
                        ? "..."
                        : t("status_menu_message")}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </AppDialog>

      <AppDialog
        open={messageOpen}
        onOpenChange={setMessageOpen}
        title={t("qr_message_title")}
        className="max-w-[380px]"
      >
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{t("qr_message_desc")}</p>
        <div className="mt-3">
          <textarea
            rows={3}
            maxLength={AppLimits.qrMessage}
            value={messageDraft}
            onChange={(e) => setMessageDraft(e.target.value)}
            placeholder={t("qr_message_hint")}
            className="w-full resize-none rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-secondary)] px-3 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--primary)]"
          />
          <p className="mt-1 text-end text-[11.5px] text-[var(--text-tertiary)]">
            {messageDraft.length}/{AppLimits.qrMessage}
          </p>
        </div>
        <DialogActions>
          <DialogButton onClick={() => setMessageOpen(false)}>{t("common_cancel")}</DialogButton>
          <DialogButton variant="primary" disabled={savingMsg} onClick={() => void handleSaveMessage()}>
            {savingMsg ? "..." : t("profile_save")}
          </DialogButton>
        </DialogActions>
      </AppDialog>

      <ConfirmDialog
        open={resetConfirmOpen}
        title={t("qr_reset")}
        message={t("qr_reset_confirm")}
        confirmLabel={t("qr_reset")}
        destructive
        onCancel={() => setResetConfirmOpen(false)}
        onConfirm={() => void handleResetQr()}
      />
    </>
  );
}
