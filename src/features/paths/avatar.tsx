"use client";

import { useState } from "react";

const TINTS = ["#e4defd", "#fde2d3", "#d8f0e0", "#fbdcea", "#fbeec8", "#d6e8fb"];

// The same person always gets the same tint, in every column.
function tintFor(id: string) {
  let hash = 0;
  for (const char of id) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  return TINTS[hash % TINTS.length];
}

export function initials(name: string) {
  const parts = name.split(" ").filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts[1]?.[0] ?? "")).toUpperCase();
}

// GitHub has a stable `.png` endpoint per profile; LinkedIn goes through
// unavatar.io (free public proxy). Anything else returns null and the
// Avatar falls back to initials on a tint.
export function avatarUrlFor(profileUrl: string | null | undefined): string | null {
  if (!profileUrl) return null;
  try {
    const url = new URL(profileUrl);
    if (url.hostname.endsWith("github.com")) {
      const user = url.pathname.replace(/^\/+/, "").split("/")[0];
      if (user) return `https://github.com/${user}.png?size=80`;
    }
    if (url.hostname.includes("linkedin.com")) {
      const match = url.pathname.match(/\/in\/([^/]+)/);
      if (match) return `https://unavatar.io/linkedin/${match[1]}`;
    }
  } catch {
    return null;
  }
  return null;
}

type Props = {
  id: string;
  name: string;
  profileUrl?: string | null;
  className?: string;
  size?: number;
};

export function Avatar({ id, name, profileUrl, className, size = 36 }: Props) {
  const url = avatarUrlFor(profileUrl);
  const [failed, setFailed] = useState(false);
  const classes = `grid shrink-0 place-items-center rounded-full overflow-hidden text-[11px] font-medium text-foreground/70 ${className ?? ""}`;
  const sized = { width: size, height: size };

  if (url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        data-avatar
        src={url}
        alt=""
        aria-hidden
        className={classes}
        style={{ ...sized, background: tintFor(id), objectFit: "cover" }}
        onError={() => setFailed(true)}
        referrerPolicy="no-referrer"
        loading="lazy"
      />
    );
  }

  return (
    <span
      data-avatar
      className={classes}
      style={{ ...sized, background: tintFor(id) }}
    >
      {initials(name)}
    </span>
  );
}
