"use client";

import { ArrowUpRight, PenLine, Play, Route as RouteIcon } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import type { BrandDeal, SponsoredPost } from "@/features/autumn/brand-deals-brief";
import { youTubeVideoId } from "@/features/autumn/youtube-videos";
import { fetchBrandRoutes, fetchPostPreviews } from "./actions";
import { Avatar } from "./avatar";
import type { BrandRoute, WarmPerson } from "./brand-routes";
import { brandProgram, typicalPay } from "./creator-pay";

// The stage for the user's brand deals: one card per brand, with real
// sponsored posts and the creators who made them. Asking one of those
// creators for an intro beats a cold message to the brand.

export type BrandDealsOutput = {
  creator?: { name: string | null; profileUrl: string };
  niche: string | null;
  brands: BrandDeal[];
  fromSaved?: boolean;
  notFound?: string[];
  timedOut?: boolean;
};

const EASE = [0.2, 0.7, 0.2, 1] as const;

export function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// "reel/ABC123" or "p/ABC123" for a public Instagram post, else null.
// Instagram serves these at /<path>/embed/ with no key.
const INSTAGRAM_POST = /instagram\.com\/(?:[\w.]+\/)?(p|reels?|tv)\/([\w-]+)/;

function instagramPostPath(url: string | null): string | null {
  if (url === null) return null;
  const match = url.match(INSTAGRAM_POST);
  if (!match) return null;
  const kind = match[1] === "reels" ? "reel" : match[1];
  return `${kind}/${match[2]}`;
}

// The video id of a TikTok post, for TikTok's embedded player.
const TIKTOK_VIDEO = /tiktok\.com\/@[^/]+\/video\/(\d+)/;

function tikTokVideoId(url: string | null): string | null {
  if (url === null) return null;
  const match = url.match(TIKTOK_VIDEO);
  return match ? match[1] : null;
}

export function BrandLogo({ brand, url, small }: { brand: string; url: string | null; small?: boolean }) {
  const host = hostOf(url);
  const [failed, setFailed] = useState(false);
  if (host && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`https://www.google.com/s2/favicons?domain=${host}&sz=64`}
        alt=""
        aria-hidden
        className={`${small ? "size-4 rounded-sm" : "size-7 rounded-md"} shrink-0 object-contain`}
        onError={() => setFailed(true)}
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <span className={`grid shrink-0 place-items-center bg-foreground/[0.06] font-semibold ${small ? "size-4 rounded-sm text-[9px]" : "size-7 rounded-md text-[12px]"}`}>
      {brand[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

// Small mono label with a hairline running to the edge.
export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <p className="shrink-0 font-mono text-[10px] tracking-[0.18em] text-foreground/40 uppercase">
        {children}
      </p>
      <span className="h-px flex-1 bg-foreground/[0.08]" />
    </div>
  );
}

function OutLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="group inline-flex w-fit items-center gap-0.5 text-[12px] text-foreground/55 underline-offset-2 transition-colors duration-150 hover:text-foreground hover:underline"
    >
      {children}
      <ArrowUpRight className="size-3 transition-transform duration-150 group-hover:translate-x-px group-hover:-translate-y-px" />
    </a>
  );
}

// The video for the row that's open: YouTube or Instagram plays, anything
// else links out.
export function PostPlayer({ post }: { post: SponsoredPost }) {
  const videoId = youTubeVideoId(post.url);
  const instagramPath = instagramPostPath(post.url);
  const frame = "rounded-lg bg-foreground/[0.06]";
  if (videoId !== null) {
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`}
        title={post.title ?? "Sponsored video"}
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        className={`aspect-video w-full max-w-[40rem] ${frame}`}
      />
    );
  }
  const tikTokId = tikTokVideoId(post.url);
  if (tikTokId !== null) {
    return (
      <iframe
        src={`https://www.tiktok.com/player/v1/${tikTokId}?autoplay=1&description=1`}
        title={post.title ?? "Sponsored video"}
        allow="autoplay; encrypted-media; fullscreen"
        className={`h-[36rem] w-full max-w-[20rem] ${frame}`}
      />
    );
  }
  if (instagramPath !== null) {
    return (
      <iframe
        src={`https://www.instagram.com/${instagramPath}/embed/`}
        title={post.title ?? "Sponsored reel"}
        allow="autoplay; encrypted-media"
        className={`h-[34rem] w-full max-w-[24rem] ${frame}`}
      />
    );
  }
  return post.url ? <OutLink href={post.url}>Open on {hostOf(post.url) ?? "source"}</OutLink> : null;
}

// Thumbnail that opens the row's player.
const PLATFORM_HOSTS: Record<string, string> = {
  YouTube: "youtube.com",
  TikTok: "tiktok.com",
  Instagram: "instagram.com",
  Facebook: "facebook.com",
  X: "x.com",
  LinkedIn: "linkedin.com",
};

// The platform's logo; hovering it shows the platform's name.
export function PlatformLogo({ platform, url, className }: { platform: string | null; url: string | null; className?: string }) {
  const host = (platform ? PLATFORM_HOSTS[platform] : null) ?? hostOf(url);
  const name = platform ?? host ?? "Post";
  if (!host) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://www.google.com/s2/favicons?domain=${host}&sz=64`}
      alt={name}
      title={name}
      referrerPolicy="no-referrer"
      className={`shrink-0 object-contain ${className ?? "size-4"}`}
    />
  );
}

// Round badge in the video's corner with the logo of the brand that paid.
// Hovering it opens into a pill with the brand's name.
function BrandBadge({ deal }: { deal: BrandDeal }) {
  const host = hostOf(deal.brandUrl);
  const brand = deal.brand ?? host ?? "Brand";
  return (
    <span
      title={`Paid by ${brand}`}
      className="group/badge absolute right-1.5 bottom-1.5 z-10 flex h-6 items-center rounded-full bg-white/95 p-0.5 text-[11px] font-medium text-foreground shadow-sm"
    >
      <span className="grid size-5 place-items-center overflow-hidden rounded-full">
        {host ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`https://www.google.com/s2/favicons?domain=${host}&sz=64`}
            alt=""
            referrerPolicy="no-referrer"
            className="size-4 object-contain"
          />
        ) : (
          <span className="text-[10px]">{brand[0]}</span>
        )}
      </span>
      <span className="max-w-0 overflow-hidden whitespace-nowrap transition-[max-width,padding] duration-200 ease-out group-hover/badge:max-w-[9rem] group-hover/badge:pr-2 group-hover/badge:pl-1">
        {brand}
      </span>
    </span>
  );
}

export function PostThumb({
  post,
  deal,
  preview,
  open,
  onToggle,
}: {
  post: SponsoredPost;
  // The brand that paid for the post, shown as a badge on the video.
  deal: BrandDeal;
  // og:image for TikTok, Instagram and LinkedIn posts (fetchPostPreviews).
  preview: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  const videoId = youTubeVideoId(post.url);
  const playable = videoId !== null || tikTokVideoId(post.url) !== null || instagramPostPath(post.url) !== null;
  const label = `${open ? "Close" : "Play"} ${post.title ?? "sponsored video"}`;
  const image = videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : preview;
  const inner = (
    <>
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />
      ) : null}
      <BrandBadge deal={deal} />
    </>
  );
  const classes = `group relative block aspect-video w-full overflow-hidden rounded-md bg-foreground/[0.06] ${
    open ? "ring-2 ring-brand ring-offset-2 ring-offset-card" : ""
  }`;
  if (!playable) {
    // LinkedIn and the rest can't play here, so the preview opens the post.
    return post.url ? (
      <a
        href={post.url}
        target="_blank"
        rel="noreferrer"
        aria-label={`Open ${post.title ?? "sponsored post"}`}
        className={`${classes} cursor-pointer transition-opacity duration-150 hover:opacity-90`}
      >
        {inner}
      </a>
    ) : (
      <div className={classes}>{inner}</div>
    );
  }
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-expanded={open}
      className={`${classes} cursor-pointer focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none active:scale-[0.98]`}
    >
      {inner}
      <span className="absolute inset-0 grid place-items-center bg-black/0 transition-colors duration-150 group-hover:bg-black/15">
        <span className="grid size-7 place-items-center rounded-full bg-black/60 text-white opacity-80 transition-opacity duration-150 group-hover:opacity-100">
          <Play className="ml-px size-3 fill-current" />
        </span>
      </span>
    </button>
  );
}

type Row = { deal: BrandDeal; post: SponsoredPost; key: string };

// One paid creator: their video, who they are, which brand paid them, and
// the ask. The creator is the way in, so the row leads with them.
function CreatorRow({
  row,
  preview,
  open,
  busy,
  onToggle,
  onIntro,
}: {
  row: Row;
  preview: string | null;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onIntro: () => void;
}) {
  const { deal, post } = row;
  const creator = post.creator;
  const name = creator.name ?? "Unknown creator";
  const pay = typicalPay(post.platform, creator.audience);
  return (
    <li className="flex flex-col gap-3 py-3">
      <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto_auto] items-center gap-4 md:grid-cols-[9rem_minmax(0,1fr)_auto_auto]">
        <PostThumb post={post} deal={deal} preview={preview} open={open} onToggle={onToggle} />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <Avatar id={creator.profileUrl ?? name} name={name} profileUrl={creator.profileUrl} size={22} />
            {creator.profileUrl ? (
              <a
                href={creator.profileUrl}
                target="_blank"
                rel="noreferrer"
                className="truncate text-[14px] font-medium underline-offset-2 hover:underline"
              >
                {name}
              </a>
            ) : (
              <p className="truncate text-[14px] font-medium">{name}</p>
            )}
            <PlatformLogo platform={post.platform} url={post.url} className="size-3.5" />
          </div>
          {post.title ? (
            <p className="line-clamp-1 text-[12px] text-foreground/55">{post.title}</p>
          ) : null}
          {post.disclosure ? <q className="line-clamp-2 text-xs text-muted-foreground">{post.disclosure}</q> : null}
        </div>
        {pay ? (
          <div className="flex flex-col items-end whitespace-nowrap" title={pay.basis}>
            <span className="text-[13px] font-medium tabular-nums">{pay.text}</span>
            <span className="text-[11px] text-foreground/45">typical at {pay.followers} followers</span>
          </div>
        ) : (
          <div />
        )}
        <button
          type="button"
          disabled={busy || (!creator.name && !creator.profileUrl)}
          onClick={onIntro}
          className="col-start-2 inline-flex shrink-0 cursor-pointer items-center gap-1.5 justify-self-start rounded-full bg-brand px-4 py-2 text-[13px] font-medium text-brand-foreground shadow-sm transition-[opacity,transform,background-color] duration-150 hover:bg-brand/90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 sm:col-auto"
        >
          <RouteIcon className="size-3.5" />
          Ask for an intro
        </button>
      </div>
      {open ? (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
        >
          <PostPlayer post={post} />
        </motion.div>
      ) : null}
    </li>
  );
}

// A person as a chip: their photo in a circle, then their name. Links to
// their profile when there is one.
export function PersonPill({
  name,
  profileUrl,
  linkedinUrl,
  photoUrl,
  note,
  title,
}: {
  name: string;
  profileUrl: string | null;
  // Where a click goes when known; the profile URL otherwise.
  linkedinUrl?: string | null;
  // Their saved LinkedIn photo, tried first.
  photoUrl?: string | null;
  // A short grey word inside the pill: "ex", "via Jonathan".
  note?: string | null;
  // Shown on hover: their exact job and dates.
  title?: string | null;
}) {
  const body = (
    <>
      <Avatar
        id={profileUrl ? personId(profileUrl) : name}
        name={name}
        profileUrl={profileUrl}
        links={[photoUrl, linkedinUrl].filter((link): link is string => Boolean(link))}
        size={22}
      />
      <span className="truncate">{name}</span>
      {note ? <span className="shrink-0 font-normal text-foreground/45">{note}</span> : null}
    </>
  );
  const classes =
    "inline-flex max-w-full shrink-0 items-center gap-1.5 rounded-full bg-foreground/[0.05] py-0.5 pr-2.5 pl-0.5 text-[13px] font-medium";
  const href = linkedinUrl ?? profileUrl;
  if (!href) {
    return (
      <span className={classes} title={title ?? undefined}>
        {body}
      </span>
    );
  }
  return (
    <a
      title={title ?? undefined}
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`${classes} cursor-pointer transition-colors duration-150 hover:bg-foreground/[0.09]`}
    >
      {body}
    </a>
  );
}

// The brand contact, for when no creator can introduce the user.
function PitchRow({ deal, busy, onPitch }: { deal: BrandDeal; busy: boolean; onPitch: () => void }) {
  const brand = deal.brand ?? "Unnamed brand";
  const contact = deal.contact;
  const program = brandProgram(deal.brand);
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <BrandLogo brand={brand} url={deal.brandUrl} />
      <p className="w-28 shrink-0 truncate text-[13px] font-medium">{brand}</p>
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {contact.name ? (
          <PersonPill name={contact.name} profileUrl={contact.profileUrl} />
        ) : (
          <span className="text-[13px] text-foreground/40">No named contact</span>
        )}
        {contact.role ? (
          <span className="truncate text-[12px] text-foreground/45">{contact.role}</span>
        ) : null}
      </div>
      {program ? <span className="hidden shrink-0 text-[12px] text-foreground/55 lg:inline">{program}</span> : null}
      {deal.creatorProgramUrl ? <OutLink href={deal.creatorProgramUrl}>Program</OutLink> : null}
      <button
        type="button"
        disabled={busy}
        onClick={onPitch}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-medium text-foreground/80 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_14%,transparent)] transition-[background-color,transform] duration-150 hover:bg-foreground/[0.06] hover:text-foreground active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <PenLine className="size-3.5" />
        Draft pitch
      </button>
    </li>
  );
}

const ROUTE_VERB: Record<BrandRoute["kind"], string> = {
  works_there: "works at",
  worked_there: "worked at",
  creator: "made a sponsored post for",
};

const ROUTE_TAG: Record<BrandRoute["kind"], string> = {
  works_there: "works there",
  worked_there: "worked there",
  creator: "did a post for them",
};

// The graph's id for a profile URL: its last path segment, which is also
// where saved LinkedIn photos are keyed.
export function personId(profileUrl: string): string {
  const trimmed = profileUrl.replace(/\/+$/, "");
  return trimmed.slice(trimmed.lastIndexOf("/") + 1).toLowerCase();
}

function firstName(name: string): string {
  return name.split(" ")[0];
}

// The brand row's picture: the people you know there as circles, then the
// brand's logo, over a soft wash made from the logo's own colours.
function RouteTile({ routes }: { routes: BrandRoute[] }) {
  const first = routes[0];
  const host = hostOf(first.brandUrl);
  const logo = host ? `https://www.google.com/s2/favicons?domain=${host}&sz=128` : null;
  const ring = "rounded-full ring-2 ring-card";
  const people: WarmPerson[] = [];
  for (const route of routes) {
    if (!people.some((person) => person.profileUrl === route.via.profileUrl)) people.push(route.via);
  }
  return (
    <div className="relative grid aspect-video w-full place-items-center overflow-hidden rounded-md bg-foreground/[0.04]">
      {logo ? (
        <div aria-hidden className="absolute inset-0">
          {/* Two blurred copies, offset, so the colours mesh instead of pooling in the middle. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logo}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute -top-1/4 -left-1/4 size-[90%] object-contain opacity-30 blur-2xl saturate-150"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logo}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute -right-1/4 -bottom-1/4 size-[90%] object-contain opacity-25 blur-2xl saturate-150"
          />
          <div className="absolute inset-0 bg-card/40" />
        </div>
      ) : null}
      <div className="relative flex items-center">
        {people.slice(0, 3).map((person, index) => (
          <span key={person.profileUrl} className={`${index > 0 ? "-ml-2.5" : ""} ${ring}`}>
            <Avatar
              id={personId(person.profileUrl)}
              name={person.name}
              profileUrl={person.profileUrl}
              links={[person.photoUrl, person.linkedinUrl].filter((link): link is string => Boolean(link))}
              size={40}
            />
          </span>
        ))}
        <span className="-ml-2.5 grid size-[40px] place-items-center rounded-full bg-card shadow-[0_1px_4px_rgba(0,0,0,0.08)] ring-2 ring-card">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" aria-hidden referrerPolicy="no-referrer" className="size-[22px] object-contain" />
          ) : (
            <BrandLogo brand={first.brand} url={first.brandUrl} small />
          )}
        </span>
      </div>
    </div>
  );
}

// The short word inside a person pill: "ex" for someone who used to work
// there, "via Jonathan" for a friend of a friend. Nothing for current staff.
function routeNote(route: BrandRoute): string | null {
  const parts: string[] = [];
  if (route.kind === "worked_there") parts.push("ex");
  if (route.through) parts.push(`via ${firstName(route.through.name)}`);
  return parts.length > 0 ? parts.join(", ") : null;
}

// Hover text for a person pill: "Software Engineer, since 2026-09".
function routeTitle(route: BrandRoute): string {
  const how = route.kind === "creator" ? `made a sponsored post for ${route.brand}` : `${ROUTE_TAG[route.kind]}`;
  return route.detail ? `${route.detail} (${how})` : how;
}

// One brand you can get into, once: everyone you know there as person
// pills, the partnerships contact in the title, and one ask for the
// warmest of them (routes come sorted warmest first).
function BrandRouteRow({ routes, busy, onAsk }: { routes: BrandRoute[]; busy: boolean; onAsk: (route: BrandRoute) => void }) {
  const best = routes[0];
  const ask = best.through ?? best.via;
  const target = routes.find((route) => route.target !== null)?.target ?? null;
  return (
    <li className="py-3">
      <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[9rem_minmax(0,1fr)_14rem_auto]">
        <RouteTile routes={routes} />
        <div className="flex min-w-0 flex-col gap-2">
          <p className="truncate text-[14px] font-medium">
            {best.brand}
            {brandProgram(best.brand) ? (
              <span className="ml-2 text-[12px] font-normal text-foreground/50">{brandProgram(best.brand)}</span>
            ) : null}
          </p>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {routes.map((route) => (
              <PersonPill
                key={`${route.via.profileUrl}-${route.kind}`}
                name={route.via.name}
                profileUrl={route.via.profileUrl}
                linkedinUrl={route.via.linkedinUrl}
                photoUrl={route.via.photoUrl}
                note={routeNote(route)}
                title={routeTitle(route)}
              />
            ))}
          </div>
        </div>
        {target ? (
          <div className="hidden min-w-0 items-center gap-2 md:flex">
            <span className="text-foreground/30" aria-hidden>
              →
            </span>
            <div className="flex min-w-0 flex-col items-start gap-0.5">
              <PersonPill name={target.name} profileUrl={target.profileUrl} linkedinUrl={target.profileUrl} title={target.role} />
              <span className="pl-1 text-[11px] text-foreground/45">runs creator deals</span>
            </div>
          </div>
        ) : (
          <span className="hidden md:block" />
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => onAsk(best)}
          className="inline-flex shrink-0 justify-self-end cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-medium text-foreground/80 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_16%,transparent)] transition-[background-color,transform] duration-150 hover:bg-foreground/[0.06] hover:text-foreground active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RouteIcon className="size-3.5" />
          Ask {firstName(ask.name)}
        </button>
      </div>
    </li>
  );
}

function askForRoute(route: BrandRoute): string {
  const target = route.target
    ? `${route.target.name}${route.target.role ? `, ${route.target.role}` : ""}${route.target.profileUrl ? ` (${route.target.profileUrl})` : ""}`
    : `whoever runs creator partnerships at ${route.brand}`;
  const how = `${route.via.name} ${ROUTE_VERB[route.kind]} ${route.brand}${route.detail ? ` (${route.detail})` : ""}`;
  const through = route.through ? ` I'd reach ${route.via.name} through ${route.through.name} (${route.through.profileUrl}).` : "";
  return `${how} (${route.via.profileUrl}).${through} Draft my ask to ${route.through?.name ?? route.via.name} for an intro to ${target}, for a brand deal with ${route.brand}.`;
}

export function BrandChip({
  label,
  deal,
  on,
  onClick,
}: {
  label: string;
  deal: BrandDeal | null;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium transition-colors duration-150 active:scale-[0.97] ${
        on ? "bg-foreground text-background" : "bg-foreground/[0.06] text-foreground/70 hover:bg-foreground/[0.1] hover:text-foreground"
      }`}
    >
      {deal ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`https://www.google.com/s2/favicons?domain=${hostOf(deal.brandUrl) ?? ""}&sz=32`}
          alt=""
          aria-hidden
          className="size-3.5 rounded-sm"
          referrerPolicy="no-referrer"
        />
      ) : null}
      {label}
    </button>
  );
}

export function BrandDeals({
  output,
  busy,
  onSend,
  onCheckCreator,
  onDraftAsk,
  onDraftPitch,
}: {
  output: BrandDealsOutput;
  busy: boolean;
  onSend: (message: string) => void;
  onCheckCreator?: (creator: SponsoredPost["creator"]) => void;
  onDraftAsk?: (route: BrandRoute) => void;
  onDraftPitch?: (deal: BrandDeal) => void;
}) {
  // null shows every brand.
  const [brandFilter, setBrandFilter] = useState<number | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [routes, setRoutes] = useState<BrandRoute[] | null>(null);
  const brandsKey = JSON.stringify(output.brands.map((deal) => deal.brand));
  useEffect(() => {
    let cancelled = false;
    const brands = output.brands.map((deal) => ({
      brand: deal.brand,
      brandUrl: deal.brandUrl,
      contact: deal.contact,
    }));
    fetchBrandRoutes(brands).then((found) => {
      if (!cancelled) setRoutes(found);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandsKey]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    const urls: string[] = [];
    for (const deal of output.brands) {
      for (const post of deal.posts) {
        if (post.url && youTubeVideoId(post.url) === null) urls.push(post.url);
      }
    }
    if (urls.length === 0) return;
    fetchPostPreviews(urls).then((found) => {
      if (!cancelled) setPreviews(found);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandsKey]);
  const filterBrand = brandFilter === null ? null : output.brands[brandFilter]?.brand;
  const shownRoutes = (routes ?? []).filter((route) => filterBrand == null || route.brand === filterBrand);
  // One row per brand, in the order their warmest route comes.
  const routeGroups: BrandRoute[][] = [];
  for (const route of shownRoutes) {
    const group = routeGroups.find((entry) => entry[0].brand === route.brand);
    if (!group) {
      routeGroups.push([route]);
      continue;
    }
    // Someone who both works and worked there shows once, at their warmest.
    if (!group.some((seen) => seen.via.profileUrl === route.via.profileUrl)) group.push(route);
  }

  const rows: Row[] = [];
  output.brands.forEach((deal, brandIndex) => {
    if (brandFilter !== null && brandFilter !== brandIndex) return;
    deal.posts.forEach((post, postIndex) => {
      rows.push({ deal, post, key: `${brandIndex}-${post.url ?? postIndex}` });
    });
  });
  const pitchDeals = brandFilter === null ? output.brands : [output.brands[brandFilter]];

  function askIntro(row: Row) {
    const creator = row.post.creator;
    if (onCheckCreator) return onCheckCreator(creator);
    const who = creator.name && creator.profileUrl ? `${creator.name} (${creator.profileUrl})` : creator.name ?? creator.profileUrl;
    onSend(
      `Find me a warm route to ${who}. They made a sponsored post for ${row.deal.brand}, and I'd like them to introduce me to ${row.deal.brand}.`,
    );
  }

  if (!output.brands.length) {
    return (
      <div className="min-h-0 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="max-w-lg rounded-2xl border bg-card p-5">
          <h2 className="font-semibold">No sourced brand deals found</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {output.timedOut
              ? "Research stopped before finding a complete result. Try one brand at a time."
              : output.notFound?.length
                ? `Research found no complete result for ${output.notFound.join(", ")}.`
                : "Try a specific brand or describe the kind of content you make."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4 pt-3 pb-6 sm:px-6">
      {output.notFound?.length ? (
        <p className="text-sm text-muted-foreground">Still needs research: {output.notFound.join(", ")}.</p>
      ) : null}
      <div className="flex shrink-0 flex-wrap gap-1.5">
        <BrandChip label="All" deal={null} on={brandFilter === null} onClick={() => setBrandFilter(null)} />
        {output.brands.map((deal, index) => (
          <BrandChip
            key={`${deal.brand}-${index}`}
            label={deal.brand ?? "Unnamed"}
            deal={deal}
            on={brandFilter === index}
            onClick={() => setBrandFilter(brandFilter === index ? null : index)}
          />
        ))}
      </div>

      <motion.section
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: EASE }}
        className="flex shrink-0 flex-col rounded-[10px] bg-card px-5 pt-4 pb-2"
      >
        <SectionLabel>Who can get you in</SectionLabel>
        {routeGroups.length + rows.length > 0 ? (
          <ul className="flex flex-col divide-y divide-foreground/[0.07]">
            {/* People you know first: they're the warmest way in. */}
            {routeGroups.map((group) => (
              <BrandRouteRow
                key={group[0].brand}
                routes={group}
                busy={busy}
                onAsk={(route) => onDraftAsk ? onDraftAsk(route) : onSend(askForRoute(route))}
              />
            ))}
            {rows.map((row) => (
              <CreatorRow
                key={row.key}
                row={row}
                preview={row.post.url ? (previews[row.post.url] ?? null) : null}
                open={openKey === row.key}
                busy={busy}
                onToggle={() => setOpenKey(openKey === row.key ? null : row.key)}
                onIntro={() => askIntro(row)}
              />
            ))}
          </ul>
        ) : (
          <p className="py-4 text-[13px] text-foreground/40">No one found for this brand yet.</p>
        )}
      </motion.section>

      <section className="flex shrink-0 flex-col rounded-[10px] bg-card px-5 pt-4 pb-2">
        <SectionLabel>Or pitch brands directly</SectionLabel>
        <ul className="flex flex-col divide-y divide-foreground/[0.07]">
          {pitchDeals.map((deal, index) => (
            <PitchRow
              key={`${deal.brand}-${index}`}
              deal={deal}
              busy={busy}
              onPitch={() => onDraftPitch ? onDraftPitch(deal) : onSend(`Draft my pitch to ${deal.contact.name ?? deal.brand} at ${deal.brand}.`)}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}
