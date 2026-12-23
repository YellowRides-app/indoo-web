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
  const [lat, setLat] = useState<number>(28.6139);
  const [lng, setLng] = useState<number>(77.209);
  const [address, setAddress] = useState("New Delhi, India");
  const [locating, setLocating] = useState(false);
  const [mode, setMode] = useState<"static" | "live">("static");
  const [liveDuration, setLiveDuration] = useState(3600);
  const [sending, setSending] = useState(false);

  const detectCurrentLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(6)));
        setLng(Number(pos.coords.longitude.toFixed(6)));
        setAddress("Current GPS Location");
        setLocating(false);
      },
      () => {
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  useEffect(() => {
    if (open) {
      detectCurrentLocation();
    }
  }, [open]);

  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.01},${lat - 0.01},${lng + 0.01},${lat + 0.01}&layer=mapnik&marker=${lat},${lng}`;

  const handleConfirm = async () => {
    setSending(true);
    try {
      await onSendLocation({
        latitude: lat,
        longitude: lng,
        isLive: mode === "live",
        liveDurationSeconds: mode === "live" ? liveDuration : undefined,
        address: address.trim() || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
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
              <iframe
                title={t("web_location_preview", undefined, "Location Preview")}
                src={osmEmbedUrl}
                className="h-full w-full border-0"
              />
              <button
                type="button"
                onClick={detectCurrentLocation}
                className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-xl bg-white/95 px-3 py-1.5 text-xs font-medium text-sky-700 ring-1 ring-slate-200 backdrop-blur hover:bg-slate-50 dark:bg-[#11151c]/90 dark:text-sky-300 dark:ring-white/15 dark:hover:bg-[#171d26]"
              >
                {locating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Compass className="h-3.5 w-3.5" />
                )}
                {t("web_location_use_my_gps", undefined, "Use My GPS")}
              </button>
            </div>

            {/* Coordinates & Label */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t("web_location_label", undefined, "Location label")}
                className="sm:col-span-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#171d26] dark:text-white"
              />
              <input
                type="number"
                step="0.0001"
                value={lat}
                onChange={(e) => setLat(Number(e.target.value))}
                placeholder={t("web_location_latitude", undefined, "Latitude")}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#171d26] dark:text-white"
              />
              <input
                type="number"
                step="0.0001"
                value={lng}
                onChange={(e) => setLng(Number(e.target.value))}
                placeholder={t("web_location_longitude", undefined, "Longitude")}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-white/10 dark:bg-[#171d26] dark:text-white"
              />
            </div>

            {/* Static vs Live selector */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("static")}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border p-3 text-left transition",
                  mode === "static"
                    ? "border-sky-500/60 bg-sky-50 text-slate-900 dark:bg-sky-500/10 dark:text-white"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:text-slate-900 dark:border-white/10 dark:bg-[#171d26]/60 dark:text-slate-400 dark:hover:text-slate-200"
                )}
              >
                <Navigation className="h-4 w-4 text-sky-600 dark:text-sky-400" />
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
              disabled={sending}
              onClick={handleConfirm}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-emerald-500 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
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
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-sky-700 hover:bg-slate-100 dark:border-white/10 dark:bg-[#171d26] dark:text-sky-300 dark:hover:bg-white/10"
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

