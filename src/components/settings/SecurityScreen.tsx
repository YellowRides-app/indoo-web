"use client";

import { useCallback, useEffect, useState } from "react";
import { EyeSlash, FingerScan, Gallery, InfoCircle, Key, Scan, SecuritySafe, ShieldTick, Status, Trash, UserMinus } from "iconsax-react";
import { Check, ChevronRight, Search, Shield } from "lucide-react";
import { useRouter } from "next/navigation";
import { ApiError, apiRequest, isDevLocalSession } from "@/services/apiClient";
import { authService } from "@/services/authService";
import { chatService } from "@/services/chatService";
import { userService } from "@/services/userService";
import { useChatStore } from "@/store/useChatStore";
import type { BlockedUser, PrivacySettings } from "@/types/api";
import { AppDialog, DialogActions, DialogButton } from "@/components/common/Dialogs";
import { Avatar } from "@/components/common/Avatar";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Column, SettingsHeader, SettingsItem, SettingsScaffold, SettingsSection, SettingsToggle, Spinner, type SubScreen, useSettingsNav } from "./ui";

const PRIVACY_DEFAULTS: PrivacySettings = {
  lastSeenVisibility: "everyone",
  onlineStatusVisibility: "everyone",
  profilePhotoVisibility: "everyone",
  aboutVisibility: "everyone",
  readReceiptsEnabled: true,
  groupAddPolicy: "contacts",
  statusVisibility: "contacts",
};

export type PrivacyTopic = "lastSeen" | "photo" | "about" | "status";

const TOPIC_META: Record<PrivacyTopic, { key: keyof PrivacySettings; exceptKey: string }> = {
  lastSeen: { key: "lastSeenVisibility", exceptKey: "lastSeenExceptUserIds" },
  photo: { key: "profilePhotoVisibility", exceptKey: "profilePhotoExceptUserIds" },
  about: { key: "aboutVisibility", exceptKey: "aboutExceptUserIds" },
  status: { key: "statusVisibility", exceptKey: "statusExceptUserIds" },
};

/** Fired after an unblock or privacy change so the Security screen stays synced. */
const BLOCKED_CHANGED = "indoo:blocked-changed";
const PRIVACY_CHANGED = "indoo:privacy-changed";

/** "918929071632" → "+91 89290 71632". */
function formatPhone(raw: string): string {
  const v = raw.replace(/\s+/g, "");
  const m = /^\+?91(\d{5})(\d{5})$/.exec(v);
  return m ? `+91 ${m[1]} ${m[2]}` : v.startsWith("+") ? v : `+${v}`;
}

function usePrivacyLevelLabel() {
  const t = useT();
  return (v: string): string => {
    if (v === "everyone") return t("privacy_everyone");
    if (v === "contacts") return t("privacy_contacts");
    if (v === "except") return t("privacy_except");
    if (v === "selected") return t("privacy_only_share");
    if (v === "same") return t("privacy_same_as_last_seen");
    return t("privacy_nobody");
  };
}

/**
 * The phone's app lock uses Face ID / the device passcode. A browser has
 * neither, so turning it on asks for a passcode that unlocks IndooChat here.
 */
function PasscodeDialog({ open, onCancel, onSave }: { open: boolean; onCancel: () => void; onSave: (pin: string) => void }) {
  const t = useT();
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = () => {
    if (!/^\d{4,6}$/.test(pin)) return setError(t("web_security_set_pin", undefined, "Set 4-6 digit PIN"));
    if (pin !== confirm) return setError("Passcodes do not match");
    setPin("");
    setConfirm("");
    setError(null);
    onSave(pin);
  };
  const field =
    "mt-3 w-full rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3 py-2.5 text-center text-[18px] tracking-[0.4em] outline-none focus:border-[var(--primary)]";
  return (
    <AppDialog open={open} onOpenChange={(o) => !o && onCancel()} title={t("security_biometric_lock")}>
      <p className="mt-2 text-[14px] text-[var(--text-secondary)]">{t("security_biometric_lock_desc")}</p>
      <input
        type="password" autoComplete="new-password"
        inputMode="numeric"
        maxLength={6}
        autoFocus
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        placeholder={t("web_app_lock_pin_hint", undefined, "Enter PIN")}
        className={field}
      />
      <input
        type="password" autoComplete="new-password"
        inputMode="numeric"
        maxLength={6}
        value={confirm}
        onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        placeholder={t("web_app_lock_pin_hint", undefined, "Enter PIN")}
        className={field}
      />
      {error && <p className="mt-2 text-[12px] text-[var(--error)]">{error}</p>}
      <DialogActions>
        <DialogButton onClick={onCancel}>{t("common_cancel")}</DialogButton>
        <DialogButton variant="primary" onClick={submit}>
          {t("profile_save")}
        </DialogButton>
      </DialogActions>
    </AppDialog>
  );
}

/** SecurityShieldScreen (settings/security_shield_screen.dart). */
export function SecurityScreen() {
  const t = useT();
  const nav = useSettingsNav();
  const showToast = useChatStore((s) => s.showToast);
  const appLockPin = useChatStore((s) => s.appLockPin);
  const setAppLockPin = useChatStore((s) => s.setAppLockPin);
  const [privacy, setPrivacy] = useState<PrivacySettings>(PRIVACY_DEFAULTS);
  const [blockedCount, setBlockedCount] = useState(0);
  const [pinOpen, setPinOpen] = useState(false);
  const levelLabel = usePrivacyLevelLabel();
  const [twoStepEnabled, setTwoStepEnabled] = useState(false);
  const [twoStepDialog, setTwoStepDialog] = useState<"set" | "change" | "disable" | null>(null);
  const [tsCurrentPin, setTsCurrentPin] = useState("");
  const [tsNewPin, setTsNewPin] = useState("");
  const [tsConfirmPin, setTsConfirmPin] = useState("");
  const [tsError, setTsError] = useState<string | null>(null);
  const [tsBusy, setTsBusy] = useState(false);

  useEffect(() => {
    const refreshPrivacy = () => {
      userService.getPrivacySettings().then(setPrivacy).catch(() => undefined);
    };
    refreshPrivacy();
    userService.getTwoStepPinEnabled().then(setTwoStepEnabled).catch(() => undefined);
    const refreshBlocked = () => void userService.getBlockedUsers().then((l) => setBlockedCount(l.length));
    refreshBlocked();
    window.addEventListener(BLOCKED_CHANGED, refreshBlocked);
    window.addEventListener(PRIVACY_CHANGED, refreshPrivacy);
    return () => {
      window.removeEventListener(BLOCKED_CHANGED, refreshBlocked);
      window.removeEventListener(PRIVACY_CHANGED, refreshPrivacy);
    };
  }, []);

  const savePrivacy = async (patch: Partial<PrivacySettings>) => {
    const prev = privacy;
    setPrivacy({ ...privacy, ...patch });
    try {
      setPrivacy(await userService.updatePrivacySettings(patch));
    } catch {
      setPrivacy(prev);
      showToast(t("profile_could_not_save_check_your"));
    }
  };

  return (
    <SettingsScaffold title={t("security_screen_title")}>
      <Column className="pb-10 pt-4">
        <SettingsHeader
          icon={ShieldTick}
          color="var(--online)"
          title={t("security_shield_header_title")}
          subtitle={t("security_shield_header_subtitle")}
        />
        {/* ListTile: Account safety & appeals */}
        <button
          type="button"
          onClick={() => nav.push("account-safety")}
          className="indoo-pressable mt-2 flex min-h-[56px] w-full items-center gap-4 px-4 text-start hover:bg-[var(--chatlist-active)]"
        >
          <Shield className="h-6 w-6 text-[var(--text-secondary)]" />
          <span className="flex-1 text-[16px] text-[var(--text-primary)]">{t("profile_account_safety_and_appeals")}</span>
          <ChevronRight className="h-6 w-6 text-[var(--text-secondary)] rtl:rotate-180" />
        </button>

        <div className="mt-8">
          <SettingsSection title={t("security_section_access_control")}>
            <SettingsToggle
              icon={FingerScan}
              title={t("security_biometric_lock")}
              subtitle={t("security_biometric_lock_desc")}
              value={!!appLockPin}
              onChange={(v) => (v ? setPinOpen(true) : setAppLockPin(null))}
              isLast={!appLockPin}
            />
            {appLockPin && (
              <SettingsItem
                icon={SecuritySafe}
                title={t("web_security_lock_now", undefined, "Lock IndooChat now")}
                trailing={t("web_security_lock_action", undefined, "Lock")}
                indent={60}
                onClick={() => useChatStore.getState().setAppLocked(true)}
                isLast
              />
            )}
          </SettingsSection>
        </div>

        <div className="mt-6">
          <SettingsSection title={t("security_section_privacy_boundaries")}>
            {(
              [
                ["lastSeen", t("security_last_seen_online"), EyeSlash, privacy.lastSeenVisibility, "privacy-lastSeen"],
                ["photo", t("privacy_photo_title"), Gallery, privacy.profilePhotoVisibility, "privacy-photo"],
                ["about", t("privacy_about_title"), InfoCircle, privacy.aboutVisibility, "privacy-about"],
                ["status", t("privacy_status_title"), Status, privacy.statusVisibility, "privacy-status"],
              ] as Array<[PrivacyTopic, string, typeof EyeSlash, string, SubScreen]>
            ).map(([topic, label, Icon, val, route]) => (
              <SettingsItem
                key={topic}
                icon={Icon}
                title={label}
                trailing={levelLabel(val)}
                indent={60}
                onClick={() => nav.push(route)}
              />
            ))}
            <SettingsItem
              icon={UserMinus}
              title={t("security_blocked_contacts")}
              trailing={t("security_status_blocked_count", { count: String(blockedCount) })}
              indent={60}
              onClick={() => nav.push("blocked")}
            />
            <SettingsToggle
              icon={Scan}
              title={t("security_read_receipts")}
              subtitle={t("security_read_receipts_desc")}
              value={privacy.readReceiptsEnabled}
              onChange={(v) => void savePrivacy({ readReceiptsEnabled: v })}
              isLast
            />
          </SettingsSection>
        </div>

        <div className="mt-6">
          <SettingsSection title={t("security_section_account")}>
            <SettingsItem
              icon={Key}
              title={t("two_step_title", undefined, "Two-Step Verification")}
              trailing={twoStepEnabled ? t("two_step_on", undefined, "On") : t("two_step_off", undefined, "Off")}
              indent={60}
              onClick={() => {
                setTsCurrentPin("");
                setTsNewPin("");
                setTsConfirmPin("");
                setTsError(null);
                setTwoStepDialog(twoStepEnabled ? "change" : "set");
              }}
            />
            {twoStepEnabled && (
              <SettingsItem
                icon={Key}
                title={t("two_step_turn_off", undefined, "Turn Off")}
                trailing=""
                indent={60}
                onClick={() => {
                  setTsCurrentPin("");
                  setTsNewPin("");
                  setTsConfirmPin("");
                  setTsError(null);
                  setTwoStepDialog("disable");
                }}
              />
            )}
            <SettingsItem
              icon={Trash}
              title={t("delete_account_title")}
              trailing=""
              indent={60}
              isLast
              onClick={() => nav.push("delete-account")}
            />
          </SettingsSection>
        </div>

        <div className="mx-4 mt-10 flex items-center gap-4 rounded-[16px] border border-[color-mix(in_srgb,var(--online)_20%,transparent)] bg-[color-mix(in_srgb,var(--online)_5%,transparent)] p-4">
          <SecuritySafe size={24} color="var(--online)" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold text-[var(--text-primary)]">{t("security_e2e_badge_title")}</p>
            <p className="text-[12px] text-[var(--text-secondary)]">{t("security_e2e_badge_subtitle")}</p>
          </div>
        </div>
      </Column>

      <AppDialog
        open={twoStepDialog !== null}
        onOpenChange={(o) => !o && !tsBusy && setTwoStepDialog(null)}
        title={
          twoStepDialog === "disable"
            ? t("two_step_turn_off", undefined, "Turn Off")
            : t("two_step_title", undefined, "Two-Step Verification")
        }
      >
        {(twoStepDialog === "change" || twoStepDialog === "disable") && (
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={tsCurrentPin}
            onChange={(e) => setTsCurrentPin(e.target.value.replace(/\D/g, ""))}
            placeholder={t("two_step_enter_pin", undefined, "Enter your 6-digit PIN")}
            className="mt-3 w-full rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3 py-2.5 text-center text-[18px] tracking-[0.4em] outline-none focus:border-[var(--primary)]"
          />
        )}
        {twoStepDialog !== "disable" && (
          <>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={tsNewPin}
              onChange={(e) => setTsNewPin(e.target.value.replace(/\D/g, ""))}
              placeholder={t("two_step_new_pin", undefined, "New 6-digit PIN")}
              className="mt-3 w-full rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3 py-2.5 text-center text-[18px] tracking-[0.4em] outline-none focus:border-[var(--primary)]"
            />
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={tsConfirmPin}
              onChange={(e) => setTsConfirmPin(e.target.value.replace(/\D/g, ""))}
              placeholder={t("two_step_confirm_pin", undefined, "Confirm PIN")}
              className="mt-3 w-full rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3 py-2.5 text-center text-[18px] tracking-[0.4em] outline-none focus:border-[var(--primary)]"
            />
          </>
        )}
        {tsError && <p className="mt-2 text-[12px] text-[var(--error)]">{tsError}</p>}
        <DialogActions>
          <DialogButton onClick={() => setTwoStepDialog(null)}>{t("common_cancel")}</DialogButton>
          <DialogButton
            variant={twoStepDialog === "disable" ? "danger" : "primary"}
            onClick={async () => {
              if (tsBusy) return;
              if (isDevLocalSession()) {
                showToast(t("two_step_failed", undefined, "Available on signed-in account"));
                setTwoStepDialog(null);
                return;
              }
              if (twoStepDialog === "disable") {
                if (tsCurrentPin.length < 4) return setTsError(t("two_step_enter_pin", undefined, "Enter your PIN"));
                setTsBusy(true);
                try {
                  await userService.disableTwoStepPin(tsCurrentPin);
                  setTwoStepEnabled(false);
                  setTwoStepDialog(null);
                  showToast(t("two_step_off", undefined, "Two-step verification turned off"));
                } catch (err) {
                  setTsError(err instanceof ApiError && (err.status === 401 || err.status === 403) ? t("two_step_pin_wrong", undefined, "Wrong PIN") : t("two_step_failed"));
                } finally {
                  setTsBusy(false);
                }
                return;
              }
              if ((twoStepDialog === "change" && tsCurrentPin.length < 4) || tsNewPin.length !== 6) {
                return setTsError(t("two_step_new_pin", undefined, "Enter a 6-digit PIN"));
              }
              if (tsNewPin !== tsConfirmPin) {
                return setTsError(t("two_step_pin_mismatch"));
              }
              setTsBusy(true);
              try {
                await userService.setTwoStepPin(tsNewPin, twoStepDialog === "change" ? tsCurrentPin : undefined);
                setTwoStepEnabled(true);
                setTwoStepDialog(null);
                showToast(t("two_step_pin_set", undefined, "PIN saved"));
              } catch (err) {
                setTsError(err instanceof ApiError && (err.status === 401 || err.status === 403) ? t("two_step_pin_wrong", undefined, "Wrong PIN") : t("two_step_failed"));
              } finally {
                setTsBusy(false);
              }
            }}
          >
            {twoStepDialog === "disable" ? t("two_step_turn_off", undefined, "Turn Off") : t("profile_save")}
          </DialogButton>
        </DialogActions>
      </AppDialog>
      <PasscodeDialog
        open={pinOpen}
        onCancel={() => setPinOpen(false)}
        onSave={(pin) => {
          setAppLockPin(pin);
          setPinOpen(false);
        }}
      />
    </SettingsScaffold>
  );
}

/** BlockedContactsScreen (settings/blocked_contacts_screen.dart). */
export function BlockedContactsScreen() {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [users, setUsers] = useState<BlockedUser[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(() => {
    setError(false);
    userService
      .listBlockedUsers({ resolveNames: true })
      .then(setUsers)
      .catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

  return (
    <SettingsScaffold title={t("profile_blocked_contacts")}>
      {error ? (
        <div className="flex h-full items-center justify-center p-6 text-center text-[15px] text-[var(--text-secondary)]">
          {t("profile_could_not_load_your_blocked")}
        </div>
      ) : users == null ? (
        <div className="flex h-full items-center justify-center">
          <Spinner />
        </div>
      ) : users.length === 0 ? (
        <div className="flex h-full flex-col items-center justify-center p-6 text-center">
          <UserMinus size={48} color="var(--text-secondary)" />
          <p className="mt-4 text-[16px] font-semibold text-[var(--text-primary)]">{t("profile_you_have_not_blocked_anyone")}</p>
          <p className="mt-2 max-w-[280px] text-[13px] text-[var(--text-secondary)]">{t("blocked_empty_body")}</p>
        </div>
      ) : (
        <Column className="py-2">
          {users.map((u, i) => {
            const name = u.displayName?.trim() ? u.displayName : u.phone ? formatPhone(u.phone) : "Unknown";
            return (
              <div key={u.userId}>
                {i > 0 && <div className="h-px bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]" />}
                <div className="flex min-h-[64px] items-center gap-4 px-4">
                  {u.avatarThumbnailUrl && !u.avatarThumbnailUrl.startsWith("/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={u.avatarThumbnailUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--bg-secondary)] text-[15px] text-[var(--text-primary)]">
                      {Array.from(name)[0]?.toUpperCase()}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 truncate text-[15px] text-[var(--text-primary)]">{name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await userService.unblockUser(u.userId);
                        setUsers((cur) => (cur ?? []).filter((x) => x.userId !== u.userId));
                        window.dispatchEvent(new Event(BLOCKED_CHANGED));
                        showToast(t("profile_name_unblocked", { name }));
                      } catch {
                        showToast(t("profile_could_not_unblock_try_again"));
                      }
                    }}
                    className="indoo-pressable rounded-[20px] px-3 py-2 text-[14px] font-medium text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]"
                  >
                    {t("profile_unblock")}
                  </button>
                </div>
              </div>
            );
          })}
        </Column>
      )}
    </SettingsScaffold>
  );
}

interface SafetyData {
  status: { suspended?: string | boolean; reason?: string } | null;
  appeals: Array<{ status?: string; reviewNote?: string }>;
}

/** AccountSafetyScreen (safety/account_safety_screen.dart). */
export function AccountSafetyScreen() {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [data, setData] = useState<SafetyData | null>(null);
  const [error, setError] = useState(false);
  const [explanation, setExplanation] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(() => {
    setError(false);
    setData(null);
    if (isDevLocalSession()) {
      setData({ status: { suspended: false }, appeals: [] });
      return;
    }
    Promise.all([
      apiRequest<SafetyData["status"]>("/safety/account", { method: "GET" }),
      apiRequest<SafetyData["appeals"]>("/safety/appeals", { method: "GET" }),
    ])
      .then(([status, appeals]) => setData({ status, appeals: Array.isArray(appeals) ? appeals : [] }))
      .catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

  const suspended = String(data?.status?.suspended) === "true";
  const pending = !!data?.appeals.some((a) => a.status === "pending");

  return (
    <SettingsScaffold title={t("safety_account_safety")} centerTitle={false} titleClassName="text-[20px] font-normal">
      <div className="h-px bg-[var(--appbar-border)]" />
      {error ? (
        <div className="flex h-full items-center justify-center">
          <button type="button" onClick={load} className="rounded-[20px] px-4 py-2 text-[14px] font-medium text-[var(--primary)] hover:bg-[var(--badge-primary-bg)]">
            {t("safety_could_not_load_retry")}
          </button>
        </div>
      ) : !data ? (
        <div className="flex h-full items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <Column className="p-5">
          <p className="text-[22px] text-[var(--text-primary)]">{suspended ? t("safety_account_suspended") : t("safety_no_active_suspension")}</p>
          {suspended && (
            <div className="mt-5">
              <p className="mb-2 text-[11px] font-black uppercase tracking-[0.06em] text-[color-mix(in_srgb,var(--text-secondary)_60%,transparent)]">
                {t("safety_section_reason")}
              </p>
              <div className="rounded-[20px] border border-[color-mix(in_srgb,var(--error)_25%,transparent)] bg-[color-mix(in_srgb,var(--error)_7%,transparent)] p-4">
                <p className="text-[14px] text-[var(--text-primary)]">{data.status?.reason ?? t("safety_policy_violation")}</p>
              </div>
              <div className="mt-5">
                {pending ? (
                  <p className="text-[14px] text-[var(--text-secondary)]">{t("safety_your_appeal_is_awaiting_review")}</p>
                ) : (
                  <>
                    <p className="text-[var(--text-secondary)]">{t("safety_appeal_intro")}</p>
                    <label className="mt-3 block">
                      <span className="text-[12px] text-[var(--text-secondary)]">{t("safety_appeal_explanation")}</span>
                      <textarea
                        rows={5}
                        maxLength={2000}
                        value={explanation}
                        onChange={(e) => setExplanation(e.target.value)}
                        className="block w-full resize-none border-b border-[var(--text-secondary)] bg-transparent py-1 text-[var(--text-primary)] caret-[var(--primary)] outline-none focus:border-[var(--primary)]"
                      />
                      <span className="block text-end text-[12px] text-[var(--text-secondary)]">{explanation.length}/2000</span>
                    </label>
                    <button
                      type="button"
                      disabled={sending}
                      onClick={async () => {
                        if (!explanation.trim()) return;
                        setSending(true);
                        try {
                          await apiRequest("/safety/appeals", { method: "POST", body: { explanation: explanation.trim() } });
                          setExplanation("");
                          load();
                        } catch {
                          showToast(t("safety_appeal_submit_failed"));
                        } finally {
                          setSending(false);
                        }
                      }}
                      className="mt-2 h-10 rounded-[20px] bg-[var(--primary)] px-6 text-[14px] font-medium text-[var(--on-primary)] disabled:opacity-50"
                    >
                      {t("safety_submit_appeal")}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
          {data.appeals.length > 0 && (
            <div className="mt-6">
              <p className="mb-2 text-[11px] font-black uppercase tracking-[0.06em] text-[color-mix(in_srgb,var(--text-secondary)_60%,transparent)]">
                {t("safety_section_appeals")}
              </p>
              <div className="overflow-hidden rounded-[20px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)]">
                {data.appeals.map((a, i) => {
                  const st = String(a.status ?? "pending").toLowerCase();
                  const label =
                    st === "accepted" || st === "approved"
                      ? t("safety_appeal_accepted")
                      : st === "rejected" || st === "denied"
                        ? t("safety_appeal_rejected")
                        : t("safety_awaiting_review");
                  return (
                    <div key={i} className="border-b border-[color-mix(in_srgb,var(--text-primary)_6%,transparent)] p-4 last:border-b-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                          {t("safety_appeal_status", { status: label })}
                        </span>
                        <span className="rounded-full bg-[var(--badge-primary-bg)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--primary)]">
                          {label}
                        </span>
                      </div>
                      {a.reviewNote && <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{a.reviewNote}</p>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Column>
      )}
    </SettingsScaffold>
  );
}

/** PrivacyAudienceScreen (privacy_audience_screen.dart): Everyone / Contacts / Except / Selected / Nobody. */
export function PrivacyAudienceScreen({ topic }: { topic: PrivacyTopic }) {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const [privacy, setPrivacy] = useState<PrivacySettings | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [pickerLevel, setPickerLevel] = useState<"except" | "selected" | null>(null);
  const [contacts, setContacts] = useState<Array<{ userId: string; name: string; avatarUrl?: string | null }>>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    userService
      .getPrivacySettings()
      .then(setPrivacy)
      .catch(() => setPrivacy(PRIVACY_DEFAULTS));
  }, []);

  const meta = TOPIC_META[topic];
  const currentLevel = String((privacy?.[meta.key] as string | undefined) ?? "everyone");
  const currentListKey = (level: string) =>
    level === "except" ? meta.exceptKey : level === "selected" ? "statusSelectedUserIds" : null;
  const listFor = (level: string): string[] => {
    const k = currentListKey(level);
    if (!k || !privacy) return [];
    const val = (privacy as Record<string, unknown>)[k];
    return Array.isArray(val) ? val.map(String) : [];
  };

  const title =
    topic === "lastSeen"
      ? t("security_last_seen_online")
      : topic === "photo"
        ? t("privacy_photo_title")
        : topic === "about"
          ? t("privacy_about_title")
          : t("privacy_status_screen_title");

  const heading =
    topic === "lastSeen"
      ? t("privacy_last_seen_heading")
      : topic === "photo"
        ? t("privacy_photo_heading")
        : topic === "about"
          ? t("privacy_about_heading")
          : t("privacy_status_heading");

  const note =
    topic === "lastSeen"
      ? t("privacy_last_seen_note")
      : topic === "status"
        ? t("privacy_status_note")
        : t("privacy_contacts_note");

  const applyUpdate = async (patch: Record<string, unknown>, keyLabel: string) => {
    if (!privacy) return;
    setSaving(keyLabel);
    try {
      const next = await userService.updatePrivacySettings(patch as Partial<PrivacySettings>);
      setPrivacy(next);
      window.dispatchEvent(new Event(PRIVACY_CHANGED));
    } catch {
      showToast(t("profile_could_not_save_check_your"));
    } finally {
      setSaving(null);
    }
  };

  const openPeoplePicker = async (level: "except" | "selected") => {
    setSelectedIds(new Set(listFor(level)));
    setSearchQuery("");
    setPickerLevel(level);
    try {
      const list = await chatService.getContacts();
      setContacts(
        list.map((c) => ({
          userId: c.userId,
          name: c.localName || c.displayName || c.phone || "IndooChat User",
          avatarUrl: c.avatarUrl ?? null,
        }))
      );
    } catch {
      setContacts([]);
    }
  };

  const options: Array<{ level: string; label: string; countHint?: string }> =
    topic === "status"
      ? [
          { level: "contacts", label: t("privacy_contacts") },
          {
            level: "except",
            label: t("privacy_except"),
            countHint: listFor("except").length ? t("privacy_excluded_count", { count: String(listFor("except").length) }) : undefined,
          },
          {
            level: "selected",
            label: t("privacy_only_share"),
            countHint: listFor("selected").length ? t("privacy_only_count", { count: String(listFor("selected").length) }) : undefined,
          },
        ]
      : [
          { level: "everyone", label: t("privacy_everyone") },
          { level: "contacts", label: t("privacy_contacts") },
          {
            level: "except",
            label: t("privacy_except"),
            countHint: listFor("except").length ? t("privacy_excluded_count", { count: String(listFor("except").length) }) : undefined,
          },
          { level: "nobody", label: t("privacy_nobody") },
        ];

  const q = searchQuery.trim().toLowerCase();
  const filteredContacts = q ? contacts.filter((c) => c.name.toLowerCase().includes(q)) : contacts;

  return (
    <SettingsScaffold title={title}>
      {!privacy ? (
        <div className="flex h-full items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <Column className="space-y-5 px-4 pb-10 pt-5">
          <div>
            <p className="mb-2 ps-2 text-[11px] font-black uppercase tracking-[0.06em] text-[color-mix(in_srgb,var(--text-secondary)_65%,transparent)]">
              {heading}
            </p>
            <div className="overflow-hidden rounded-[22px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)]">
              {options.map((opt, idx) => {
                const selected = currentLevel === opt.level;
                return (
                  <div key={opt.level}>
                    {idx > 0 && <div className="ms-4 h-px bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]" />}
                    <button
                      type="button"
                      disabled={saving !== null}
                      onClick={() => {
                        if (opt.level === "except" || opt.level === "selected") {
                          void openPeoplePicker(opt.level);
                        } else if (opt.level !== currentLevel) {
                          void applyUpdate({ [meta.key]: opt.level }, opt.level);
                        }
                      }}
                      className="indoo-pressable flex w-full items-center gap-3 px-4 py-3.5 text-start hover:bg-[var(--chatlist-active)]"
                    >
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-[15px]", selected ? "font-bold text-[var(--primary)]" : "font-medium text-[var(--text-primary)]")}>
                          {opt.label}
                        </span>
                        {opt.countHint && <span className="block text-[12px] text-[var(--text-secondary)]">{opt.countHint}</span>}
                      </span>
                      {saving === opt.level ? (
                        <Spinner />
                      ) : selected ? (
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary)] text-white">
                          <Check className="h-3.5 w-3.5" strokeWidth={3} />
                        </span>
                      ) : (
                        <span className="h-5 w-5 rounded-full border border-[var(--appbar-border)]" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {topic === "lastSeen" && (
            <div>
              <p className="mb-2 ps-2 text-[11px] font-black uppercase tracking-[0.06em] text-[color-mix(in_srgb,var(--text-secondary)_65%,transparent)]">
                {t("privacy_online_heading")}
              </p>
              <div className="overflow-hidden rounded-[22px] bg-[color-mix(in_srgb,var(--bg-secondary)_35%,transparent)]">
                {(
                  [
                    ["everyone", t("privacy_everyone")],
                    ["same", t("privacy_same_as_last_seen")],
                  ] as const
                ).map(([val, label], idx) => {
                  const selected = privacy.onlineStatusVisibility === val;
                  return (
                    <div key={val}>
                      {idx > 0 && <div className="ms-4 h-px bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]" />}
                      <button
                        type="button"
                        disabled={saving !== null}
                        onClick={() => val !== privacy.onlineStatusVisibility && void applyUpdate({ onlineStatusVisibility: val }, `online-${val}`)}
                        className="indoo-pressable flex w-full items-center gap-3 px-4 py-3.5 text-start hover:bg-[var(--chatlist-active)]"
                      >
                        <span className={cn("flex-1 text-[15px]", selected ? "font-bold text-[var(--primary)]" : "font-medium text-[var(--text-primary)]")}>
                          {label}
                        </span>
                        {selected ? (
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--primary)] text-white">
                            <Check className="h-3.5 w-3.5" strokeWidth={3} />
                          </span>
                        ) : (
                          <span className="h-5 w-5 rounded-full border border-[var(--appbar-border)]" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <p className="px-2 text-[12.5px] leading-[1.45] text-[var(--text-secondary)]">{note}</p>
        </Column>
      )}

      <AppDialog
        open={pickerLevel !== null}
        onOpenChange={(o) => !o && setPickerLevel(null)}
        title={pickerLevel === "except" ? t("privacy_pick_except") : t("privacy_pick_only")}
      >
        <div className="mt-2 flex items-center gap-2 rounded-[12px] bg-[var(--input-field-bg)] px-3">
          <Search className="h-4 w-4 text-[var(--text-secondary)]" />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("chat_search_chats")}
            className="h-10 flex-1 bg-transparent text-[14px] outline-none placeholder:text-[var(--text-tertiary)]"
          />
        </div>
        <div className="mt-3 max-h-[45dvh] space-y-1 overflow-y-auto">
          {filteredContacts.map((c) => {
            const checked = selectedIds.has(c.userId);
            return (
              <button
                key={c.userId}
                type="button"
                onClick={() =>
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(c.userId)) next.delete(c.userId);
                    else next.add(c.userId);
                    return next;
                  })
                }
                className="flex w-full items-center gap-3 rounded-[12px] px-2 py-2 text-start hover:bg-[var(--chatlist-active)]"
              >
                <Avatar name={c.name} src={c.avatarUrl} size="sm" />
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{c.name}</span>
                <span
                  className={cn(
                    "flex h-5 w-5 items-center justify-center rounded-full border",
                    checked ? "border-[var(--primary)] bg-[var(--primary)] text-white" : "border-[var(--appbar-border)]"
                  )}
                >
                  {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                </span>
              </button>
            );
          })}
          {filteredContacts.length === 0 && (
            <p className="py-6 text-center text-[13px] text-[var(--text-secondary)]">{t("contacts_empty")}</p>
          )}
        </div>
        <DialogActions>
          <DialogButton onClick={() => setPickerLevel(null)}>{t("common_cancel")}</DialogButton>
          <DialogButton
            variant="primary"
            onClick={() => {
              if (!pickerLevel || selectedIds.size === 0) return;
              const listKey = currentListKey(pickerLevel);
              const lvl = pickerLevel;
              setPickerLevel(null);
              void applyUpdate(
                {
                  [meta.key]: lvl,
                  ...(listKey ? { [listKey]: Array.from(selectedIds) } : {}),
                },
                lvl
              );
            }}
          >
            {`${t("profile_setup_done")} (${selectedIds.size})`}
          </DialogButton>
        </DialogActions>
      </AppDialog>
    </SettingsScaffold>
  );
}

/** DeleteAccountScreen (account/screen/delete_account_screen.dart). */
export function DeleteAccountScreen() {
  const t = useT();
  const router = useRouter();
  const showToast = useChatStore((s) => s.showToast);
  const closeSettingsDrawer = useChatStore((s) => s.closeSettingsDrawer);
  const [reason, setReason] = useState("");
  const [confirmWord, setConfirmWord] = useState("");
  const [pin, setPin] = useState("");
  const [pinPromptOpen, setPinPromptOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const canDelete = !busy && confirmWord.trim().toUpperCase() === "DELETE";

  const executeDelete = async (twoStepPin?: string) => {
    setBusy(true);
    try {
      await userService.deleteAccount(reason.trim(), twoStepPin);
      if (isDevLocalSession()) {
        showToast(t("delete_account_done"));
        setBusy(false);
        return;
      }
      await authService.logout();
      closeSettingsDrawer();
      showToast(t("delete_account_done"));
      router.replace("/login");
    } catch (err) {
      setBusy(false);
      if (twoStepPin && err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        showToast(t("two_step_pin_wrong", undefined, "Incorrect two-step PIN"));
      } else {
        showToast(t("delete_account_failed"));
      }
    }
  };

  const handleStartDelete = async () => {
    if (!canDelete) return;
    if (isDevLocalSession()) {
      await executeDelete();
      return;
    }
    const needPin = await userService.getTwoStepPinEnabled();
    if (needPin) {
      setPin("");
      setPinPromptOpen(true);
      return;
    }
    await executeDelete();
  };

  const points = [
    t("delete_account_point_profile"),
    t("delete_account_point_devices"),
    t("delete_account_point_contacts"),
    t("delete_account_point_data"),
  ];

  return (
    <SettingsScaffold title={t("delete_account_title")}>
      <Column className="space-y-4 px-5 pb-10 pt-5">
        <div className="flex justify-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--error)_10%,transparent)]">
            <Trash size={32} color="var(--error)" />
          </span>
        </div>
        <div>
          <p className="text-[16px] font-bold text-[var(--text-primary)]">{t("delete_account_intro")}</p>
          <ul className="mt-3 space-y-2 text-[14px] leading-[1.45] text-[var(--text-secondary)]">
            {points.map((pt, i) => (
              <li key={i} className="flex items-start gap-2">
                <span className="mt-0.5 text-[var(--text-tertiary)]">•</span>
                <span>{pt}</span>
              </li>
            ))}
          </ul>
        </div>

        <label className="block">
          <span className="text-[12px] font-semibold text-[var(--text-secondary)]">{t("delete_account_reason")}</span>
          <textarea
            rows={3}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="mt-1.5 w-full resize-none rounded-[14px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3.5 py-2.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--primary)]"
          />
        </label>

        <label className="block">
          <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
            {t("delete_account_confirm_hint", { word: "DELETE" })}
          </span>
          <input
            type="text"
            autoComplete="off"
            value={confirmWord}
            onChange={(e) => setConfirmWord(e.target.value)}
            placeholder="DELETE"
            className="mt-1.5 h-11 w-full rounded-[14px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3.5 text-[15px] font-semibold uppercase tracking-wide text-[var(--text-primary)] outline-none focus:border-[var(--error)]"
          />
        </label>

        <button
          type="button"
          disabled={!canDelete}
          onClick={() => void handleStartDelete()}
          className="indoo-pressable flex h-12 w-full items-center justify-center rounded-full bg-[var(--error)] text-[15px] font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-45"
        >
          {busy ? <Spinner /> : t("delete_account_button")}
        </button>
      </Column>

      <AppDialog
        open={pinPromptOpen}
        onOpenChange={(o) => !o && setPinPromptOpen(false)}
        title={t("two_step_title", undefined, "Two-Step Verification")}
      >
        <p className="mt-2 text-[13.5px] text-[var(--text-secondary)]">
          {t("two_step_enter_pin", undefined, "Enter your 6-digit two-step PIN to confirm.")}
        </p>
        <input
          type="password"
          inputMode="numeric"
          maxLength={6}
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          className="mt-3 w-full rounded-[12px] border border-[var(--appbar-border)] bg-[var(--bg-primary)] px-3 py-2.5 text-center text-[18px] tracking-[0.4em] outline-none focus:border-[var(--primary)]"
        />
        <DialogActions>
          <DialogButton onClick={() => setPinPromptOpen(false)}>{t("common_cancel")}</DialogButton>
          <DialogButton
            variant="danger"
            onClick={() => {
              if (pin.length < 4) return;
              setPinPromptOpen(false);
              void executeDelete(pin);
            }}
          >
            {t("delete_account_button")}
          </DialogButton>
        </DialogActions>
      </AppDialog>
    </SettingsScaffold>
  );
}

