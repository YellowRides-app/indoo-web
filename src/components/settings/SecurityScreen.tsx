"use client";

import { useCallback, useEffect, useState } from "react";
import { EyeSlash, FingerScan, Scan, SecuritySafe, ShieldTick, UserMinus } from "iconsax-react";
import { ChevronRight, Shield } from "lucide-react";
import { apiRequest } from "@/services/apiClient";
import { userService } from "@/services/userService";
import { useChatStore } from "@/store/useChatStore";
import type { BlockedUser, PrivacySettings } from "@/types/api";
import { AppDialog, DialogActions, DialogButton } from "@/components/common/Dialogs";
import { useT } from "@/lib/i18n";
import { Column, PickerSheet, SettingsHeader, SettingsItem, SettingsScaffold, SettingsSection, SettingsToggle, Spinner, useSettingsNav } from "./ui";

const PRIVACY_DEFAULTS: PrivacySettings = {
  lastSeenVisibility: "contacts",
  onlineStatusVisibility: "contacts",
  profilePhotoVisibility: "everyone",
  aboutVisibility: "everyone",
  readReceiptsEnabled: true,
  groupAddPolicy: "contacts",
  statusVisibility: "contacts",
};

type Visibility = "everyone" | "contacts" | "nobody";

/** Fired after an unblock so the Security screen's count stays right. */
const BLOCKED_CHANGED = "indoo:blocked-changed";

/** "918929071632" → "+91 89290 71632". */
function formatPhone(raw: string): string {
  const v = raw.replace(/\s+/g, "");
  const m = /^\+?91(\d{5})(\d{5})$/.exec(v);
  return m ? `+91 ${m[1]} ${m[2]}` : v.startsWith("+") ? v : `+${v}`;
}

/** _visibilityLabel (hardcoded English on the phone). */
function visibilityLabel(v: string): string {
  return v === "everyone" ? "Everyone" : v === "nobody" ? "Nobody" : "My contacts";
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);

  useEffect(() => {
    userService.getPrivacySettings().then(setPrivacy).catch(() => undefined);
    const refreshBlocked = () => void userService.getBlockedUsers().then((l) => setBlockedCount(l.length));
    refreshBlocked();
    window.addEventListener(BLOCKED_CHANGED, refreshBlocked);
    return () => window.removeEventListener(BLOCKED_CHANGED, refreshBlocked);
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
              isLast
            />
          </SettingsSection>
        </div>

        <div className="mt-6">
          <SettingsSection title={t("security_section_privacy_boundaries")}>
            <SettingsItem
              icon={EyeSlash}
              title={t("security_last_seen_online")}
              trailing={visibilityLabel(privacy.lastSeenVisibility)}
              indent={60}
              onClick={() => setPickerOpen(true)}
            />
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

        <div className="mx-4 mt-10 flex items-center gap-4 rounded-[16px] border border-[color-mix(in_srgb,var(--online)_20%,transparent)] bg-[color-mix(in_srgb,var(--online)_5%,transparent)] p-4">
          <SecuritySafe size={24} color="var(--online)" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-bold text-[var(--text-primary)]">{t("security_e2e_badge_title")}</p>
            <p className="text-[12px] text-[var(--text-secondary)]">{t("security_e2e_badge_subtitle")}</p>
          </div>
        </div>
      </Column>

      <PickerSheet<Visibility>
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={t("profile_who_can_see_my_last")}
        options={(["everyone", "contacts", "nobody"] as Visibility[]).map((v) => ({ value: v, label: visibilityLabel(v) }))}
        current={(["everyone", "nobody"].includes(privacy.lastSeenVisibility) ? privacy.lastSeenVisibility : "contacts") as Visibility}
        onPick={(v) => void savePrivacy({ lastSeenVisibility: v, onlineStatusVisibility: v })}
      />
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
          <p className="mt-4 text-[15px] text-[var(--text-secondary)]">{t("profile_you_have_not_blocked_anyone")}</p>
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
            <>
              <p className="mt-3 text-[var(--text-secondary)]">{data.status?.reason ?? t("safety_policy_violation")}</p>
              <div className="mt-4">
                {pending ? (
                  <p className="text-[var(--text-secondary)]">{t("safety_your_appeal_is_awaiting_review")}</p>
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
            </>
          )}
          {data.appeals.map((a, i) => (
            <div key={i} className="py-3">
              <p className="text-[16px] text-[var(--text-primary)]">{t("safety_appeal_status", { status: String(a.status) })}</p>
              <p className="text-[14px] text-[var(--text-secondary)]">{a.reviewNote ?? t("safety_awaiting_review")}</p>
            </div>
          ))}
        </Column>
      )}
    </SettingsScaffold>
  );
}

