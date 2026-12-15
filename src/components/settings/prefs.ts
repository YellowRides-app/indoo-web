"use client";

import { create } from "zustand";

/**
 * Settings that the phone keeps only on the device (SharedPreferences):
 * DevicePrefs (settings_controller.dart), BackupSettings (backup_settings.dart),
 * the App Language country and on-device translation languages.
 */

export type BackupFrequency = "manual" | "daily" | "weekly" | "monthly";

export interface BackupSettings {
  frequency: BackupFrequency;
  includeImages: boolean;
  includeVideos: boolean;
  includeVoice: boolean;
  includeDocuments: boolean;
  wifiOnly: boolean;
  encrypted: boolean;
  googleAccountEmail: string | null;
  lastBackupAt: string | null;
  lastBackupBytes: number | null;
  lastError: string | null;
}

export const DEFAULT_BACKUP: BackupSettings = {
  frequency: "manual",
  includeImages: true,
  includeVideos: false,
  includeVoice: true,
  includeDocuments: true,
  wifiOnly: true,
  encrypted: false,
  googleAccountEmail: null,
  lastBackupAt: null,
  lastBackupBytes: null,
  lastError: null,
};

export const BACKUP_FREQUENCIES: BackupFrequency[] = ["manual", "daily", "weekly", "monthly"];

/** BackupFrequency.label (hardcoded English on the phone). */
export function frequencyLabel(f: BackupFrequency): string {
  switch (f) {
    case "manual":
      return 'Only when I tap "Back up"';
    case "daily":
      return "Daily";
    case "weekly":
      return "Weekly";
    case "monthly":
      return "Monthly";
  }
}

const FREQ_DAYS: Record<BackupFrequency, number | null> = { manual: null, daily: 1, weekly: 7, monthly: 30 };

/** backupWarning(): a problem the user should fix, or null. */
export function backupWarning(s: BackupSettings, needsAccount: boolean): string | null {
  const days = FREQ_DAYS[s.frequency];
  if (days == null) return null;
  if (needsAccount && s.googleAccountEmail == null) {
    return 'Automatic backups are on, but no Google account is selected. Tap "Google account" to choose one, or nothing will be backed up.';
  }
  if (s.lastError != null) return `Last automatic backup failed: ${s.lastError}`;
  if (s.lastBackupAt) {
    const ageDays = Math.floor((Date.now() - new Date(s.lastBackupAt).getTime()) / 86_400_000);
    if (ageDays > days * 2) {
      return `Your last backup was ${ageDays} days ago. Open IndooChat on Wi-Fi or tap "Back up" to back up now.`;
    }
  }
  return null;
}

interface DevicePrefsState {
  haptics: boolean;
  autoDownloadPhotos: boolean;
  autoDownloadVideos: boolean;
  autoDownloadDocuments: boolean;
  backup: BackupSettings;
  /** Country of the chosen App Language (pt-BR vs pt-PT, zh-CN vs zh-TW). */
  appLangCountry: string | null;
  /** Translation languages kept on this device (ML Kit codes). */
  translationLangs: string[];
  translationWifiOnly: boolean;
  set: (patch: Partial<Omit<DevicePrefsState, "set" | "setBackup" | "hydrate" | "hydrated">>) => void;
  setBackup: (patch: Partial<BackupSettings>) => void;
  hydrated: boolean;
  hydrate: () => void;
}

const KEY = "indoochat-device-prefs";

type Persisted = Pick<
  DevicePrefsState,
  | "haptics"
  | "autoDownloadPhotos"
  | "autoDownloadVideos"
  | "autoDownloadDocuments"
  | "backup"
  | "appLangCountry"
  | "translationLangs"
  | "translationWifiOnly"
>;

function persist(s: Persisted) {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        haptics: s.haptics,
        autoDownloadPhotos: s.autoDownloadPhotos,
        autoDownloadVideos: s.autoDownloadVideos,
        autoDownloadDocuments: s.autoDownloadDocuments,
        backup: s.backup,
        appLangCountry: s.appLangCountry,
        translationLangs: s.translationLangs,
        translationWifiOnly: s.translationWifiOnly,
      })
    );
  } catch {
    // storage full or blocked
  }
}

export const useDevicePrefs = create<DevicePrefsState>((set, get) => ({
  haptics: true,
  autoDownloadPhotos: true,
  autoDownloadVideos: true,
  autoDownloadDocuments: true,
  backup: DEFAULT_BACKUP,
  appLangCountry: null,
  translationLangs: [],
  translationWifiOnly: false,
  hydrated: false,
  set: (patch) => {
    set(patch);
    persist(get());
  },
  setBackup: (patch) => {
    set({ backup: { ...get().backup, ...patch } });
    persist(get());
  },
  hydrate: () => {
    if (get().hydrated) return;
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const p = JSON.parse(raw) as Partial<Persisted>;
        set({ ...p, backup: { ...DEFAULT_BACKUP, ...(p.backup ?? {}) } });
      }
    } catch {
      // ignore bad data
    }
    set({ hydrated: true });
  },
}));
