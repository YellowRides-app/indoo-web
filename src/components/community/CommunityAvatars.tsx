"use client";

import { useState } from "react";
import { People, VolumeHigh } from "iconsax-react";

/** Rounded-square community avatar (groups are circles) — community_widgets.dart. */
export function CommunityAvatar({
  iconUrl,
  size = 48,
  announcement = false,
}: {
  iconUrl?: string | null;
  size?: number;
  announcement?: boolean;
}) {
  const Icon = announcement ? VolumeHigh : People;
  // A deleted or unreachable icon falls back to the default.
  const [broken, setBroken] = useState<string | null>(null);
  const showImage = !!iconUrl?.startsWith("http") && broken !== iconUrl;
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden bg-[color-mix(in_srgb,var(--primary)_12%,transparent)]"
      style={{ width: size, height: size, borderRadius: size * 0.28 }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={iconUrl!} alt="" onError={() => setBroken(iconUrl!)} className="h-full w-full object-cover" />
      ) : (
        <Icon size={size * 0.5} color="var(--primary)" />
      )}
    </span>
  );
}

/** Circle avatar for a group inside a community. */
export function CommunityGroupAvatar({
  iconUrl,
  announcement = false,
  size = 48,
}: {
  iconUrl?: string | null;
  announcement?: boolean;
  size?: number;
}) {
  const Icon = announcement ? VolumeHigh : People;
  // A deleted or unreachable icon falls back to the default.
  const [broken, setBroken] = useState<string | null>(null);
  const showImage = !!iconUrl?.startsWith("http") && broken !== iconUrl;
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--primary)_12%,transparent)]"
      style={{ width: size, height: size }}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={iconUrl!} alt="" onError={() => setBroken(iconUrl!)} className="h-full w-full object-cover" />
      ) : (
        <Icon size={20} color="var(--primary)" />
      )}
    </span>
  );
}
