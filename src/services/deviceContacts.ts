"use client";

import { indooDb } from "@/db/indooDb";
import { chatService } from "@/services/chatService";

export const WEB_CONTACTS_KEY = "indoochat-web-contacts";
export const DEV_LOCAL_CONTACTS_KEY = "indoochat-local-contacts";
export const AUTO_DEVICE_CONTACT_KEY = "indoochat-save-to-device";

export interface SavedWebContact {
  userId: string;
  name: string;
  phone: string;
  about?: string | null;
  avatarUrl?: string | null;
  isRegistered?: boolean;
}

/** "9876543210" -> "+91 98765 43210" (mirrors Flutter ContactsRepository). */
export function formatPhoneDisplay(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length === 10) return `+91 ${d.slice(0, 5)} ${d.slice(5)}`;
  if (d.length === 12 && d.startsWith("91")) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`;
  const trimmed = raw.trim();
  return trimmed.startsWith("+") ? trimmed : `+${trimmed}`;
}

/** Builds all lookup/sync variants so backend /contacts/sync matches Postgres `user.phone`. */
export function normalizePhoneVariants(raw: string): {
  digits: string;
  e164: string;
  formatted: string;
  variants: string[];
  localNamesMap: (name: string) => Record<string, string>;
} {
  const digits = raw.replace(/\D/g, "");
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const formatted = formatPhoneDisplay(raw);
  const e164 =
    digits.length === 10
      ? `+91${digits}`
      : digits.length === 12 && digits.startsWith("91")
        ? `+${digits}`
        : raw.trim().startsWith("+")
          ? raw.trim().replace(/\s+/g, "")
          : `+${digits}`;

  const variantSet = new Set<string>(
    [
      digits,
      last10,
      last10.length === 10 ? `91${last10}` : "",
      last10.length === 10 ? `+91${last10}` : "",
      e164,
      formatted,
      raw.trim(),
    ].filter(Boolean)
  );
  const variants = [...variantSet];

  return {
    digits,
    e164,
    formatted,
    variants,
    localNamesMap: (name: string) => {
      const cleanName = name.trim();
      const map: Record<string, string> = {};
      for (const v of variants) map[v] = cleanName;
      return map;
    },
  };
}

export function readStoredContacts(): SavedWebContact[] {
  if (typeof window === "undefined") return [];
  const merged = new Map<string, SavedWebContact>();
  for (const key of [DEV_LOCAL_CONTACTS_KEY, WEB_CONTACTS_KEY]) {
    try {
      const arr = JSON.parse(window.localStorage.getItem(key) || "[]");
      if (!Array.isArray(arr)) continue;
      for (const item of arr as Array<Partial<SavedWebContact> & { displayName?: string }>) {
        if (!item?.userId) continue;
        merged.set(item.userId, {
          userId: item.userId,
          name: (item.name || item.displayName || item.phone || "").trim(),
          phone: item.phone || "",
          about: item.about ?? null,
          avatarUrl: item.avatarUrl ?? null,
          isRegistered: item.isRegistered ?? !item.userId.startsWith("unreg:"),
        });
      }
    } catch {
      // ignore invalid storage
    }
  }
  return [...merged.values()];
}

export async function persistSavedContact(contact: SavedWebContact): Promise<void> {
  if (typeof window !== "undefined") {
    for (const key of [WEB_CONTACTS_KEY, DEV_LOCAL_CONTACTS_KEY]) {
      try {
        const existing = JSON.parse(window.localStorage.getItem(key) || "[]");
        const arr = Array.isArray(existing) ? existing : [];
        const rest = arr.filter(
          (x: { userId?: string; phone?: string }) =>
            x?.userId !== contact.userId &&
            (!contact.phone || x?.phone?.replace(/\D/g, "") !== contact.phone.replace(/\D/g, ""))
        );
        window.localStorage.setItem(key, JSON.stringify([...rest, contact]));
      } catch {
        // ignore quota errors
      }
    }
  }

  try {
    await indooDb.contacts.put({
      userId: contact.userId,
      displayName: contact.name || contact.phone,
      phone: contact.phone,
      about: contact.about ?? null,
      avatarUrl: contact.avatarUrl ?? null,
      updatedAt: Date.now(),
    });

    if (contact.name && !contact.userId.startsWith("unreg:")) {
      const matchingChats = await indooDb.chats.where("kind").equals("direct").toArray();
      const target = matchingChats.find((c) => c.peerUserId === contact.userId);
      if (target && target.title !== contact.name) {
        await indooDb.chats.update(target.id, { title: contact.name, updatedAt: Date.now() });
      }
    }
  } catch {
    // ignore IndexedDB unavailability
  }
}

export async function removeStoredContact(userId: string, phone?: string | null): Promise<void> {
  const digits = phone ? phone.replace(/\D/g, "") : "";
  if (typeof window !== "undefined") {
    for (const key of [WEB_CONTACTS_KEY, DEV_LOCAL_CONTACTS_KEY]) {
      try {
        const existing = JSON.parse(window.localStorage.getItem(key) || "[]");
        if (!Array.isArray(existing)) continue;
        const next = existing.filter(
          (x: { userId?: string; phone?: string }) =>
            x?.userId !== userId && (!digits || x?.phone?.replace(/\D/g, "") !== digits)
        );
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
    }
  }
  try {
    await indooDb.contacts.delete(userId);
  } catch {
    // ignore IndexedDB unavailability
  }
}

export function buildVCard(name: string, phone: string): string {
  const cleanName = name.trim().replace(/[\r\n;]/g, " ");
  const parts = cleanName.split(/\s+/).filter(Boolean);
  const first = parts[0] ?? cleanName;
  const last = parts.slice(1).join(" ");
  const { e164 } = normalizePhoneVariants(phone);
  return [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${last};${first};;;`,
    `FN:${cleanName}`,
    `TEL;TYPE=CELL:${e164}`,
    "NOTE:Saved via IndooChat",
    "END:VCARD",
  ].join("\r\n");
}

/** Exports a standard `.vcf` vCard file so the OS/phone Contacts app saves it too. */
export function saveToDeviceContactsFile(name: string, phone: string): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const vcf = buildVCard(name, phone);
    const blob = new Blob([vcf], { type: "text/vcard;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const safeFile = name.trim().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "_") || "contact";
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeFile}.vcf`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

export function canPickDeviceContacts(): boolean {
  if (typeof navigator === "undefined") return false;
  const nav = navigator as unknown as { contacts?: { select?: unknown } };
  return Boolean(nav.contacts && typeof nav.contacts.select === "function");
}

export async function pickFromDeviceContacts(): Promise<Array<{ name: string; phone: string }>> {
  if (!canPickDeviceContacts()) return [];
  const nav = navigator as unknown as {
    contacts: { select: (props: string[], opts?: { multiple?: boolean }) => Promise<Array<{ name?: string[]; tel?: string[] }>> };
  };
  const picked = await nav.contacts.select(["name", "tel"], { multiple: true });
  const out: Array<{ name: string; phone: string }> = [];
  for (const c of picked ?? []) {
    const phone = c.tel?.find((t) => t.trim())?.trim();
    if (!phone) continue;
    const name = c.name?.find((n) => n.trim())?.trim() || formatPhoneDisplay(phone);
    out.push({ name, phone });
  }
  return out;
}

export function getAutoSaveToDevicePref(): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(AUTO_DEVICE_CONTACT_KEY) !== "false";
}

export function setAutoSaveToDevicePref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(AUTO_DEVICE_CONTACT_KEY, String(enabled));
}

export interface SaveContactEverywhereResult {
  contact: SavedWebContact;
  registeredOnIndooChat: boolean;
  exportedDeviceFile: boolean;
}

/**
 * Saves a contact across:
 * 1. IndooChat backend account (`POST /contacts/sync` with `localNames` -> syncs to Mobile App too),
 * 2. IndooChat Web stores (`indooDb.contacts` + local storage + DM chat titles),
 * 3. Device Contacts (.vcf download when enabled), whether registered or not yet on IndooChat.
 */
export async function saveContactEverywhere({
  name,
  phone,
  saveToDevice = true,
}: {
  name: string;
  phone: string;
  saveToDevice?: boolean;
}): Promise<SaveContactEverywhereResult> {
  const cleanName = name.trim();
  const norm = normalizePhoneVariants(phone);
  if (!cleanName || norm.digits.length < 7) {
    throw new Error("Please enter a valid name and phone number");
  }

  let registeredUserId: string | undefined;
  let avatarUrl: string | null = null;
  let about: string | null = null;

  try {
    const res = (await chatService.syncContacts(
      norm.variants,
      norm.localNamesMap(cleanName)
    )) as {
      registered?: Array<{
        userId?: string;
        avatarUrl?: string | null;
        photoUrl?: string | null;
        about?: string | null;
      }>;
    };
    const hit = (res?.registered ?? []).find((r) => r.userId);
    if (hit?.userId) {
      registeredUserId = hit.userId;
      avatarUrl = hit.avatarUrl ?? hit.photoUrl ?? null;
      about = hit.about ?? null;
    }
  } catch {
    // Still keep the contact saved locally + device Contacts if offline or rate-limited
  }

  const isRegistered = Boolean(registeredUserId);
  const contact: SavedWebContact = {
    userId: registeredUserId || `unreg:${norm.digits}`,
    name: cleanName,
    phone: norm.formatted,
    avatarUrl,
    about,
    isRegistered,
  };

  await persistSavedContact(contact);
  const exportedDeviceFile = saveToDevice ? saveToDeviceContactsFile(cleanName, norm.e164) : false;

  return {
    contact,
    registeredOnIndooChat: isRegistered,
    exportedDeviceFile,
  };
}
