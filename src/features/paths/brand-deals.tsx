"use client";

import { ArrowUpRight, PenLine, Play, Route as RouteIcon } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import type { BrandDeal, SponsoredPost } from "@/features/autumn/brand-deals-brief";
import { youTubeVideoId } from "@/features/autumn/youtube-videos";
import { fetchBrandRoutes } from "./actions";
import { Avatar } from "./avatar";
import type { BrandRoute } from "./brand-routes";

// The stage for the user's brand deals: one card per brand, with real
// sponsored posts and the creators who made them. Asking one of those
// creators for an intro beats a cold message to the brand.

export type BrandDealsOutput = {
  creator?: { name: string | null; profileUrl: string };
  niche: string | null;
  brands: BrandDeal[];
  fromSaved?: boolean;
};

const EASE = [0.2, 0.7, 0.2, 1] as const;

function hostOf(url: string | null): string | null {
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

function BrandLogo({ brand, url, small }: { brand: string; url: string | null; small?: boolean }) {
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
function SectionLabel({ children }: { children: React.ReactNode }) {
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
function PostPlayer({ post }: { post: SponsoredPost }) {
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
function PostThumb({ post, open, onToggle }: { post: SponsoredPost; open: boolean; onToggle: () => void }) {
  const videoId = youTubeVideoId(post.url);
  const playable = videoId !== null || instagramPostPath(post.url) !== null;
  const label = `${open ? "Close" : "Play"} ${post.title ?? "sponsored video"}`;
  const inner = videoId ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className="size-full object-cover"
    />
  ) : (
    <span className="absolute bottom-1.5 left-2 text-[10px] font-medium text-foreground/55">
      {post.platform ?? hostOf(post.url) ?? "Post"}
    </span>
  );
  const classes = `group relative block aspect-video w-full overflow-hidden rounded-md bg-foreground/[0.06] ${
    open ? "ring-2 ring-brand ring-offset-2 ring-offset-card" : ""
  }`;
  if (!playable) {
    return <div className={classes}>{inner}</div>;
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
  open,
  busy,
  onToggle,
  onIntro,
}: {
  row: Row;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onIntro: () => void;
}) {
  const { deal, post } = row;
  const creator = post.creator;
  const name = creator.name ?? "Unknown creator";
  const brand = deal.brand ?? "Unnamed brand";
  const meta: string[] = [];
  // The thumbnail already says YouTube; other platforms are worth naming.
  const platform = post.platform === "YouTube" ? null : post.platform;
  for (const part of [creator.audience, platform]) {
    if (part) meta.push(part);
  }
  return (
    <li className="flex flex-col gap-3 py-3">
      <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[9rem_minmax(0,1fr)_9.5rem_auto]">
        <PostThumb post={post} open={open} onToggle={onToggle} />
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
            {meta.length > 0 ? (
              <span className="shrink-0 text-[12px] text-foreground/45 tabular-nums">{meta.join(" · ")}</span>
            ) : null}
          </div>
          {post.title ? (
            <p className="line-clamp-1 text-[12px] text-foreground/55">{post.title}</p>
          ) : null}
        </div>
        <div className="hidden min-w-0 items-center gap-2 md:flex">
          <BrandLogo brand={brand} url={deal.brandUrl} />
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-[13px] font-medium">{brand}</p>
            <p className="text-[11px] text-foreground/45">paid them</p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy || !creator.name}
          onClick={onIntro}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-[12px] font-medium text-brand-foreground transition-[opacity,transform] duration-150 hover:bg-brand/90 active:scale-[0.97] disabled:cursor-default disabled:opacity-40"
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

// The brand contact, for when no creator can introduce the user.
function PitchRow({ deal, busy, onPitch }: { deal: BrandDeal; busy: boolean; onPitch: () => void }) {
  const brand = deal.brand ?? "Unnamed brand";
  const contact = deal.contact;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <BrandLogo brand={brand} url={deal.brandUrl} />
      <p className="w-28 shrink-0 truncate text-[13px] font-medium">{brand}</p>
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        {contact.name ? (
          contact.profileUrl ? (
            <a
              href={contact.profileUrl}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-[13px] underline-offset-2 hover:underline"
            >
              {contact.name}
            </a>
          ) : (
            <span className="shrink-0 text-[13px]">{contact.name}</span>
          )
        ) : (
          <span className="text-[13px] text-foreground/40">No named contact</span>
        )}
        {contact.role ? (
          <span className="truncate text-[12px] text-foreground/45">{contact.role}</span>
        ) : null}
      </div>
      {deal.creatorProgramUrl ? <OutLink href={deal.creatorProgramUrl}>Program</OutLink> : null}
      <button
        type="button"
        disabled={busy}
        onClick={onPitch}
        className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium text-foreground/70 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_12%,transparent)] transition-[background-color,transform] duration-150 hover:bg-foreground/[0.04] hover:text-foreground active:scale-[0.97] disabled:cursor-default disabled:opacity-40"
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

// One warm way in: someone you know who knows the brand. Same columns as
// a creator row, so the two kinds mix in one list.
function WarmRouteRow({ route, busy, onAsk }: { route: BrandRoute; busy: boolean; onAsk: () => void }) {
  const first = route.through ?? route.via;
  const detail: string[] = [];
  if (route.through) detail.push(`Through ${route.through.name}`);
  if (route.detail) detail.push(route.detail);
  if (route.target) detail.push(`can reach ${route.target.name}`);
  return (
    <li className="py-3">
      <div className="grid grid-cols-[7.5rem_minmax(0,1fr)_auto] items-center gap-4 md:grid-cols-[9rem_minmax(0,1fr)_9.5rem_auto]">
        <div className="grid aspect-video w-full place-items-center rounded-md bg-brand/[0.07]">
          <div className="flex items-center">
            {route.through ? (
              <Avatar id={route.through.profileUrl} name={route.through.name} profileUrl={route.through.profileUrl} size={36} />
            ) : null}
            <span className={route.through ? "-ml-2.5 rounded-full ring-2 ring-card" : ""}>
              <Avatar id={route.via.profileUrl} name={route.via.name} profileUrl={route.via.profileUrl} size={40} />
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex min-w-0 items-center gap-2">
            <a
              href={route.via.profileUrl}
              target="_blank"
              rel="noreferrer"
              className="truncate text-[14px] font-medium underline-offset-2 hover:underline"
            >
              {route.via.name}
            </a>
            <span className="shrink-0 rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand">
              {route.through ? "Friend of a friend" : "You know them"}
            </span>
          </div>
          {detail.length > 0 ? (
            <p className="line-clamp-1 text-[12px] text-foreground/55">{detail.join(" · ")}</p>
          ) : null}
        </div>
        <div className="hidden min-w-0 items-center gap-2 md:flex">
          <BrandLogo brand={route.brand} url={route.brandUrl} />
          <div className="flex min-w-0 flex-col">
            <p className="truncate text-[13px] font-medium">{route.brand}</p>
            <p className="text-[11px] text-foreground/45">{ROUTE_TAG[route.kind]}</p>
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onAsk}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-[12px] font-medium text-brand-foreground transition-[opacity,transform] duration-150 hover:bg-brand/90 active:scale-[0.97] disabled:cursor-default disabled:opacity-40"
        >
          <RouteIcon className="size-3.5" />
          Ask {first.name.split(" ")[0]}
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

function BrandChip({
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
}: {
  output: BrandDealsOutput;
  busy: boolean;
  onSend: (message: string) => void;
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
  const filterBrand = brandFilter === null ? null : output.brands[brandFilter]?.brand;
  const shownRoutes = (routes ?? []).filter((route) => filterBrand == null || route.brand === filterBrand);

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
    const who = creator.profileUrl ? `${creator.name} (${creator.profileUrl})` : creator.name;
    onSend(
      `Find me a warm route to ${who}. They made a sponsored post for ${row.deal.brand}, and I'd like them to introduce me to ${row.deal.brand}.`,
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pt-1 pb-6">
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
        {shownRoutes.length + rows.length > 0 ? (
          <ul className="flex flex-col divide-y divide-foreground/[0.07]">
            {/* People you know first: they're the warmest way in. */}
            {shownRoutes.map((route) => (
              <WarmRouteRow
                key={`${route.brand}-${route.via.profileUrl}-${route.kind}`}
                route={route}
                busy={busy}
                onAsk={() => onSend(askForRoute(route))}
              />
            ))}
            {rows.map((row) => (
              <CreatorRow
                key={row.key}
                row={row}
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
              onPitch={() =>
                onSend(`Draft my pitch to ${deal.contact.name ?? deal.brand} at ${deal.brand}.`)
              }
            />
          ))}
        </ul>
      </section>
    </div>
  );
}
