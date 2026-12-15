/**
 * Signal address device numbers, exactly as the phone computes them
 * (indoochat-main-app/lib/core/encryption/device_directory.dart
 * `signalDeviceNumber`).
 *
 * The phone ("primary", empty or missing id) is 1. A linked device gets the
 * first 4 bytes of sha256(utf8(deviceId)), big-endian, & 0x7FFFFFFF, with 2
 * added when the result is below 2. The number is local only: it picks which
 * Signal session to use and never goes on the wire.
 */

export const PRIMARY_DEVICE = "primary";

export function isPrimaryDeviceId(deviceId?: string | null): boolean {
  return !deviceId || deviceId === PRIMARY_DEVICE;
}

/** Number from the first 4 bytes of a sha256 digest (split out for tests). */
export function deviceNumberFromDigest(h: Uint8Array): number {
  const n = ((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) & 0x7fffffff;
  return n < 2 ? n + 2 : n;
}

export async function signalDeviceNumber(deviceId?: string | null): Promise<number> {
  if (isPrimaryDeviceId(deviceId)) return 1;
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(deviceId as string)
  );
  return deviceNumberFromDigest(new Uint8Array(digest));
}
