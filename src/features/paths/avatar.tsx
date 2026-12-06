"use client";

import { useState } from "react";
import { isLogoUrl } from "./company";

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

const PHOTO_HOSTS = ["licdn.com", "mixrank.com"];

function isSavedPhoto(url: URL) {
  return url.hostname.endsWith(".supabase.co") && url.pathname.startsWith("/storage/");
}

// Goes through /api/photo, which only passes real photos (LinkedIn sources
// sometimes answer with a login page or a placeholder).
function checkedPhoto(url: string) {
  return `/api/photo?url=${encodeURIComponent(url)}`;
}

// GitHub has a stable `.png` endpoint per profile. LinkedIn photos come from
// what Autumn saved (src/features/paths/linkedin-photos.ts) or through
// unavatar.io. Anything else returns null.
// px: how wide the photo is drawn. GitHub serves any size, so big avatars
// (the strength chart) ask for a bigger one instead of stretching 80px.
export function avatarUrlFor(profileUrl: string | null | undefined, px = 80): string | null {
  if (!profileUrl) return null;
  try {
    const url = new URL(profileUrl);
    // A company's logo (src/features/paths/company.ts): shown as is.
    if (isLogoUrl(profileUrl)) return profileUrl;
    // A LinkedIn photo we saved: served from our own storage, as is.
    if (isSavedPhoto(url)) return profileUrl;
    if (PHOTO_HOSTS.some((host) => url.hostname.endsWith(host))) return checkedPhoto(profileUrl);
    if (url.hostname.endsWith("github.com")) {
      const user = url.pathname.replace(/^\/+/, "").split("/")[0];
      if (user) return `https://github.com/${user}.png?size=${px}`;
    }
    if (url.hostname.includes("linkedin.com")) {
      const match = url.pathname.match(/\/in\/([^/]+)/);
      if (match) return checkedPhoto(`https://unavatar.io/linkedin/${match[1]}?fallback=false`);
    }
  } catch {
    return null;
  }
  return null;
}

// Extra profile links for a person, e.g. the signed-in user's GitHub and
// LinkedIn from /profile. The graph only knows one URL per person.
const extraLinks = new Map<string, string[]>();
export function setAvatarLinks(id: string, links: (string | null | undefined)[] | undefined) {
  extraLinks.set(id, (links ?? []).filter((link): link is string => Boolean(link)));
}

// Every photo we could show: a saved LinkedIn photo, then the LinkedIn
// profile's photo, then GitHub, then the rest.
function photoCandidates(
  id: string,
  profileUrl: string | null | undefined,
  more: (string | null | undefined)[] = [],
  px = 80,
): string[] {
  const links = [profileUrl, ...more, ...(extraLinks.get(id) ?? [])].filter(
    (link): link is string => Boolean(link),
  );
  const rank = (link: string) =>
    link.includes(".supabase.co/storage/") || PHOTO_HOSTS.some((host) => link.includes(host))
      ? 0
      : link.includes("linkedin.com")
        ? 1
        : link.includes("github.com")
          ? 2
          : 3;
  const urls: string[] = [];
  for (const link of [...new Set(links)].sort((a, b) => rank(a) - rank(b))) {
    const url = avatarUrlFor(link, px);
    if (url && !urls.includes(url)) urls.push(url);
  }
  return urls;
}

// The photo an avatar will try first, so a page can load it ahead of time.
export function firstPhotoFor(id: string, profileUrl?: string | null): string | null {
  return photoCandidates(id, profileUrl)[0] ?? null;
}

type Props = {
  id: string;
  name: string;
  profileUrl?: string | null;
  // Other profiles of the same person (GitHub, LinkedIn) to take a photo from.
  links?: (string | null | undefined)[];
  className?: string;
  size?: number;
  // Square photo that covers its parent (a tile), instead of a circle.
  fill?: boolean;
};

export function Avatar({ id, name, profileUrl, links, className, size = 36, fill = false }: Props) {
  // Small avatars keep the 80px photo (the one the landing preloads);
  // big ones ask for one sharp on a 2x screen.
  const px = size <= 48 ? 80 : Math.min(460, Math.ceil((size * 2) / 80) * 80);
  const candidates = photoCandidates(id, profileUrl, links, px);
  // How many sources failed to load; falls through to the next one. Starts
  // over when the sources change (e.g. a LinkedIn photo was just found).
  const sourcesKey = candidates.join("|");
  const [failed, setFailed] = useState(0);
  const [seenKey, setSeenKey] = useState(sourcesKey);
  if (seenKey !== sourcesKey) {
    setSeenKey(sourcesKey);
    setFailed(0);
  }
  const url = candidates[failed] ?? null;
  const shape = fill ? "" : "rounded-full";
  const classes = `grid shrink-0 place-items-center ${shape} overflow-hidden text-[11px] font-medium text-foreground/70 ${className ?? ""}`;
  const sized = fill ? { width: "100%", height: "100%" } : { width: size, height: size };

  // A company logo shows whole, on nothing, not cropped into a circle like
  // a face.
  if (url && isLogoUrl(url)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        data-avatar
        src={url}
        alt=""
        aria-hidden
        className={`shrink-0 ${className ?? ""}`}
        style={{ ...sized, objectFit: "contain", padding: Math.round(size * 0.06) }}
        key={url}
        onError={() => setFailed((count) => count + 1)}
        referrerPolicy="no-referrer"
        loading="lazy"
      />
    );
  }

  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        data-avatar
        src={url}
        alt=""
        aria-hidden
        className={classes}
        style={{ ...sized, background: tintFor(id), objectFit: "cover" }}
        key={url}
        onError={() => setFailed((count) => count + 1)}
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
