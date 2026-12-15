"use client";

import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Maximize2, Navigation, PauseCircle, Radio } from "lucide-react";
import { indooDb, type LocalMessage } from "@/db/indooDb";
import { useT } from "@/lib/i18n";
import { chatService } from "@/services/chatService";
import { useAuthStore } from "@/store/useAuthStore";

const W = 250;
const H = 154;
const ZOOM = 15;
const TILE = 256;

/** location_preview_map.dart, as OpenStreetMap raster tiles centred on the point. */
function StaticMap({ lat, lng }: { lat: number; lng: number }) {
  const scale = TILE * 2 ** ZOOM;
  const px = ((lng + 180) / 360) * scale;
  const sin = Math.sin((lat * Math.PI) / 180);
  const py = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  const left = px - W / 2;
  const top = py - H / 2;
  const tiles: Array<{ x: number; y: number; key: string }> = [];
  const max = 2 ** ZOOM;
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + W) / TILE); tx++) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + H) / TILE); ty++) {
      if (ty < 0 || ty >= max) continue;
      tiles.push({ x: tx, y: ty, key: `${tx}-${ty}` });
    }
  }
  return (
    <div className="absolute inset-0 overflow-hidden bg-[#e8e4dc] dark:bg-[#2a2f36]">
      {tiles.map((tile) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={tile.key}
          src={`https://tile.openstreetmap.org/${ZOOM}/${((tile.x % max) + max) % max}/${tile.y}.png`}
          alt=""
          draggable={false}
          loading="lazy"
          className="pointer-events-none absolute max-w-none select-none"
          style={{ width: TILE, height: TILE, left: tile.x * TILE - left, top: tile.y * TILE - top }}
        />
      ))}
    </div>
  );
}

function remainingLabel(ms: number): string {
  if (ms <= 0) return "Ended";
  const minutes = Math.min(1440, Math.max(1, Math.ceil(ms / 60000)));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `${hours} hr` : `${hours} hr ${rest} min`;
}

/** location_bubble.dart LocationBubble (+ location_message.dart live state). */
export function LocationBubble({
  message,
  isOwn,
  onOpen,
}: {
  message: LocalMessage;
  isOwn: boolean;
  onOpen: () => void;
}) {
  const t = useT();
  const meta = message.meta;
  const self = useAuthStore((s) => s.user);
  const contact = useLiveQuery(
    () => (isOwn || !message.senderId ? undefined : indooDb.contacts.get(message.senderId)),
    [isOwn, message.senderId]
  );
  const photo = isOwn ? self?.avatarUrl : contact?.avatarUrl;
  const [photoFailed, setPhotoFailed] = useState(false);

  const live = message.contentType === "live_location" || Boolean(meta?.isLive) || Boolean(meta?.liveStopped);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, [live]);

  const lat = meta?.latitude;
  const lng = meta?.longitude;
  if (
    lat == null ||
    lng == null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  ) {
    return <p className="text-[15px]">{t("chat_location_unavailable")}</p>;
  }

  const expiry = meta?.liveExpiresAt ?? 0;
  const ended = live && (Boolean(meta?.liveStopped) || (expiry > 0 && expiry <= now));
  const active = live && !ended;
  const liveStatus = ended ? "Ended" : "Live";
  const secondary = "color-mix(in srgb, currentColor 68%, transparent)";
  const address = meta?.address || "";

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") onOpen();
      }}
      className="w-[250px] max-w-full cursor-pointer"
    >
      <div className="relative h-[154px] w-full overflow-hidden rounded-[13px]">
        <StaticMap lat={lat} lng={lng} />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="flex h-[66px] w-[66px] items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_13%,transparent)] p-[9px]">
            <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white p-[3px] shadow-[0_2px_9px_rgba(0,0,0,0.16)]">
              {photo && !photoFailed ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt="" onError={() => setPhotoFailed(true)} className="h-full w-full rounded-full object-cover" />
              ) : (
                <span className="h-[18px] w-[18px] rounded-full bg-[var(--primary)]" />
              )}
            </span>
          </span>
        </div>
        <span className="absolute start-[9px] top-[9px] inline-flex items-center gap-[5px] rounded-[9px] bg-[color-mix(in_srgb,var(--bg-primary)_96%,transparent)] px-[9px] py-[6px]">
          {live ? (
            active ? (
              <Radio className="h-3 w-3 text-[var(--primary)]" />
            ) : (
              <PauseCircle className="h-3 w-3 text-[var(--primary)]" />
            )
          ) : (
            <Navigation className="h-3 w-3 text-[var(--primary)]" />
          )}
          <span className="text-[10px] font-bold text-[var(--text-primary)]">{live ? liveStatus : "Location"}</span>
        </span>
        <span className="absolute end-[9px] top-[9px] flex h-[29px] w-[29px] items-center justify-center rounded-[9px] bg-[color-mix(in_srgb,var(--bg-primary)_96%,transparent)]">
          <Maximize2 className="h-[13px] w-[13px] text-[var(--primary)]" />
        </span>
      </div>
      <p className="mt-[11px] text-[14px] font-bold">{live ? t("location_live") : t("location_shared")}</p>
      <p className="mt-1 line-clamp-2 text-[12px] leading-[1.35]" style={{ color: secondary }}>
        {address || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}
      </p>
      {live && (
        <>
          {active && expiry > 0 && (
            <div className="mt-2 flex flex-wrap gap-x-2.5 gap-y-1">
              <span className="text-[10px]" style={{ color: secondary }}>
                {t("location_time_left", { time: remainingLabel(expiry - now) })}
              </span>
            </div>
          )}
          {isOwn && active && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void chatService.stopLiveLocation(message.conversationId, message.id);
              }}
              className="mt-1 min-h-[32px] min-w-[48px] rounded-[8px] text-[11px] font-medium hover:bg-black/5"
            >
              {t("chat_stop_sharing")}
            </button>
          )}
        </>
      )}
    </div>
  );
}
