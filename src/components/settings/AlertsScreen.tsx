"use client";

import { useEffect, useState } from "react";
import { Mobile, Music, Notification as NotificationIcon, NotificationBing, StatusUp, VolumeHigh } from "iconsax-react";
import { userService } from "@/services/userService";
import { soundService } from "@/services/soundService";
import type { DevNotificationPreferences } from "@/services/devLocalData";
import { useChatStore } from "@/store/useChatStore";
import { useT } from "@/lib/i18n";
import { setCachedNotificationPrefs } from "./notifications";
import { useDevicePrefs } from "./prefs";
import { Column, SettingsHeader, SettingsScaffold, SettingsSection, SettingsToggle } from "./ui";

const DEFAULTS: DevNotificationPreferences = {
  globalEnabled: true,
  messagePreview: true,
  sound: true,
  vibration: true,
  tone: "default",
};

/** AlertsPulseScreen (settings/alerts_pulse_screen.dart). */
export function AlertsScreen() {
  const t = useT();
  const showToast = useChatStore((s) => s.showToast);
  const inAppSounds = useChatStore((s) => s.inAppSounds);
  const setInAppSounds = useChatStore((s) => s.setInAppSounds);
  const deliveryPulse = useChatStore((s) => s.deliveryPulse);
  const setDeliveryPulse = useChatStore((s) => s.setDeliveryPulse);
  const haptics = useDevicePrefs((s) => s.haptics);
  const setPrefs = useDevicePrefs((s) => s.set);
  const [prefs, setNotif] = useState<DevNotificationPreferences>(DEFAULTS);

  useEffect(() => {
    userService
      .getNotificationPreferences()
      .then((p) => {
        setNotif(p);
        setCachedNotificationPrefs(p);
      })
      .catch(() => undefined);
  }, []);

  const save = async (patch: Partial<DevNotificationPreferences>) => {
    const prev = prefs;
    const next = { ...prefs, ...patch };
    setNotif(next);
    try {
      const saved = await userService.updateNotificationPreferences(next);
      setNotif({ ...next, ...saved });
      setCachedNotificationPrefs(saved);
    } catch {
      setNotif(prev);
      showToast(t("profile_could_not_save_check_your"));
    }
  };

  return (
    <SettingsScaffold title={t("profile_notifications")}>
      <Column className="pb-10 pt-4">
        <SettingsHeader
          icon={NotificationBing}
          color="var(--pro-gold)"
          title={t("alerts_pulse_header_title")}
          subtitle={t("alerts_pulse_header_subtitle")}
        />
        <div className="mt-8">
          <SettingsSection title={t("alerts_section_notifications")}>
            <SettingsToggle
              icon={NotificationIcon}
              title={t("alerts_push_notifications")}
              subtitle={t("alerts_push_notifications_desc")}
              value={prefs.globalEnabled}
              onChange={(v) => {
                // The browser has to allow notifications before any can show.
                if (v && typeof Notification !== "undefined" && Notification.permission === "default") {
                  void Notification.requestPermission();
                }
                void save({ globalEnabled: v });
              }}
            />
            <SettingsToggle
              icon={Music}
              title={t("alerts_notification_tone")}
              subtitle={t("alerts_notification_tone_default")}
              value={prefs.sound}
              onChange={(v) => {
                void save({ sound: v, tone: v ? "default" : "silent" });
                if (v) soundService.play("notification");
              }}
            />
            <SettingsToggle
              icon={VolumeHigh}
              title={t("alerts_in_app_sounds")}
              subtitle={t("alerts_in_app_sounds_desc")}
              value={inAppSounds}
              onChange={setInAppSounds}
              isLast
            />
          </SettingsSection>
        </div>
        <div className="mt-6">
          <SettingsSection title={t("alerts_section_pulse_feedback")}>
            <SettingsToggle
              icon={StatusUp}
              title={t("alerts_delivery_pulse")}
              subtitle={t("alerts_delivery_pulse_desc")}
              value={deliveryPulse}
              onChange={setDeliveryPulse}
            />
            <SettingsToggle
              icon={Mobile}
              title={t("alerts_haptic_feedback")}
              subtitle={t("alerts_haptic_feedback_desc")}
              value={haptics}
              onChange={(v) => {
                setPrefs({ haptics: v });
                void save({ vibration: v });
              }}
              isLast
            />
          </SettingsSection>
        </div>
      </Column>
    </SettingsScaffold>
  );
}
