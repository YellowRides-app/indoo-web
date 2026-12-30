"use client";

import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Compass, ExternalLink, Loader2, MapPin, Navigation, Radio, StopCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { LocalMessage } from "@/db/indooDb";
import { useT } from "@/lib/i18n";

interface LocationPickerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSendLocation: (payload: {
    latitude: number;
    longitude: number;
    isLive: boolean;
    liveDurationSeconds?: number;
    address: string;
  }) => Promise<void>;
}

interface GpsFix {
  latitude: number;
  longitude: number;
  at: number;
}

/** The browser's own position. There is no other source: a place can't be typed or picked. */
function readGps(): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("no geolocation"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          at: Date.now(),
        }),
      reject,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

const LIVE_DURATIONS = [
  { labelKey: "web_location_duration_15_min", label: "15 min", seconds: 900 },
  { labelKey: "web_location_duration_1_hour", label: "1 hour", seconds: 3600 },
  { labelKey: "mute_8_hours", label: "8 hours", seconds: 28800 },
];

export function LocationPickerModal({
  open,
  onOpenChange,
  onSendLocation,
}: LocationPickerModalProps) {
  const t = useT();
  const [fix, setFix] = useState<GpsFix | null>(null);
  const [failed, setFailed] = useState(false);
  const [locating, setLocating] = useState(false);
  const [mode, setMode] = useState<"static" | "live">("static");
  const [liveDuration, setLiveDuration] = useState(3600);
  const [sending, setSending] = useState(false);

  const locate = async (): Promise<GpsFix | null> => {
    setLocating(true);
    setFailed(false);
    try {
      const next = await readGps();
      setFix(next);
      return next;
    } catch {
      setFix(null);
      setFailed(true);
      return null;
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setFix(null);
    void locate();
  }, [open]);

  const osmEmbedUrl = fix
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${fix.longitude - 0.01},${fix.latitude - 0.01},${fix.longitude + 0.01},${fix.latitude + 0.01}&layer=mapnik&marker=${fix.latitude},${fix.longitude}`
    : null;

  const handleConfirm = async () => {
    if (!fix) return;
    setSending(true);
    try {
      // The user may have moved while this dialog was open.
      const current = Date.now() - fix.at > 30_000 ? await locate() : fix;
      if (!current) return;
      await onSendLocation({
        latitude: current.latitude,
        longitude: current.longitude,
        isLive: mode === "live",
        liveDurationSeconds: mode === "live" ? liveDuration : undefined,
        address: t("web_location_current", undefined, "Current Location"),
      });
      onOpenChange(false);
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm dark:bg-black/75" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[94vw] max-w-xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#11151c] dark:text-slate-100">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-white/10">
            <Dialog.Title className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
              <MapPin className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              {t("chat_share_location")}
            </Dialog.Title>
            <Dialog.Close aria-label={t("common_close", undefined, "Close")} className="pointer-coarse:p-2.5 rounded-full p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white">
              <X className="h-4 w-4" />
            </Dialog.Close>
          </div>

          <div className="space-y-4 p-5">
            {/* Interactive Map Preview */}
            <div className="relative h-56 w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-[#171d26]">
              {osmEmbedUrl ? (
                <iframe
                  title={t("web_location_preview", undefined, "Location Preview")}
                  src={osmEmbedUrl}
                  className="h-full w-full border-0"
                />
              ) : (
                <p
                  role="status"
                  className="flex h-full items-center justify-center px-8 text-center text-xs text-slate-600 dark:text-slate-300"
                >
                  {failed
                    ? t(
                        "web_location_unavailable",
                        undefined,
                        "Your location isn't available. Allow location access for this site, then try again."
                      )
                    : t("web_location_finding", undefined, "Finding your location…")}
                </p>
              )}
              <button
                type="button"
                disabled={locating}
                onClick={() => void locate()}
                className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-xl bg-white/95 px-3 py-1.5 text-xs font-medium text-[var(--primary)] ring-1 ring-slate-200 backdrop-blur hover:bg-slate-50 dark:bg-[#11151c]/90 dark:ring-white/15 dark:hover:bg-[#171d26]"
              >
                {locating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Compass className="h-3.5 w-3.5" />
                )}
                {t("web_location_use_my_gps", undefined, "Use My GPS")}
              </button>
            </div>

            {/* Static vs Live selector */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("static")}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border p-3 text-left transition",
                  mode === "static"
                    ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-slate-900 dark:text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-white/10 dark:bg-[#171d26]/60 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                <Navigation className="h-4 w-4 text-[var(--primary)]" />
                <div>
                  <p className="text-xs font-semibold">{t("web_location_current", undefined, "Current Location")}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{t("web_location_one_time_pin", undefined, "One-time pin")}</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setMode("live")}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border p-3 text-left transition",
                  mode === "live"
                    ? "border-emerald-500/60 bg-emerald-50 text-slate-900 dark:bg-emerald-500/10 dark:text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-white/10 dark:bg-[#171d26]/60 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                <Radio className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="text-xs font-semibold">{t("web_location_share_live", undefined, "Share Live Location")}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{t("web_location_realtime_updates", undefined, "Real-time updates")}</p>
                </div>
              </button>
            </div>

            {mode === "live" && (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">{t("web_location_duration", undefined, "Duration:")}</span>
                {LIVE_DURATIONS.map((d) => (
                  <button
                    key={d.seconds}
                    type="button"
                    onClick={() => setLiveDuration(d.seconds)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-medium transition",
                      liveDuration === d.seconds
                        ? "bg-emerald-500 text-white dark:text-slate-950"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-[#171d26] dark:text-slate-300 dark:hover:bg-[#1e2632]"
                    )}
                  >
                    {t(d.labelKey, undefined, d.label)}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={sending || locating || !fix}
              onClick={handleConfirm}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] py-2.5 text-sm font-semibold text-[var(--on-primary)] transition hover:brightness-110 disabled:opacity-50"
            >
              {sending && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "live"
                ? t("web_location_start_live", undefined, "Start Sharing Live Location")
                : t("web_location_send_current", undefined, "Send Current Location")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface LiveLocationViewerModalProps {
  message: LocalMessage | null;
  isOwn: boolean;
  onClose: () => void;
  onStopSharing: (message: LocalMessage) => void;
}

export function LiveLocationViewerModal({
  message,
  isOwn,
  onClose,
  onStopSharing,
}: LiveLocationViewerModalProps) {
  const t = useT();
  if (!message?.meta) return null;
  const lat = message.meta.latitude ?? 28.6139;
  const lng = message.meta.longitude ?? 77.209;
  const isLive = Boolean(message.meta.isLive && !message.meta.liveStopped);
  const osmUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.015},${lat - 0.015},${lng + 0.015},${lat + 0.015}&layer=mapnik&marker=${lat},${lng}`;
  const gmapsUrl = `https://www.google.com/maps?q=${lat},${lng}`;

  return (
    <Dialog.Root open={Boolean(message)} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm dark:bg-black/80" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[88dvh] sm:h-[80vh] w-[94vw] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#11151c] dark:text-slate-100">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-white/10">
            <div className="flex items-center gap-2.5">
              <MapPin className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              <div>
                <Dialog.Title className="text-sm font-semibold text-slate-900 dark:text-white">
                  {message.meta.address || t("location_shared")}
                </Dialog.Title>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {lat.toFixed(5)}, {lng.toFixed(5)}{" "}
                  {isLive && (
                    <span className="ml-2 inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-500 dark:bg-emerald-400" />
                      {t("web_location_live_active", undefined, "Live active")}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={gmapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-[var(--primary)] hover:bg-slate-100 dark:border-white/10 dark:bg-[#171d26] dark:hover:bg-white/10"
              >
                {t("web_location_open_maps", undefined, "Open Maps")}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button aria-label={t("common_close", undefined, "Close")}
                type="button"
                onClick={onClose}
                className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative flex-1 bg-slate-100 dark:bg-[#090b0f]">
            <iframe title={t("web_location_fullscreen_map", undefined, "Fullscreen Map")} src={osmUrl} className="h-full w-full border-0" />
          </div>

          {isOwn && isLive && (
            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 dark:border-white/10 dark:bg-[#141922]">
              <span className="text-xs text-slate-600 dark:text-slate-400">
                {t("web_location_you_are_sharing", undefined, "You are actively sharing your live location in this chat.")}
              </span>
              <button
                type="button"
                onClick={() => {
                  onStopSharing(message);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 px-4 py-2 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/40 hover:bg-rose-500/30"
              >
                <StopCircle className="h-4 w-4" />
                {t("chat_stop_sharing")}
              </button>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

