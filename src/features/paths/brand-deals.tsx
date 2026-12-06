"use client";

import { ArrowUpRight, PenLine, Play, Route as RouteIcon } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import type { BrandDeal, SponsoredPost } from "@/features/autumn/brand-deals-brief";
import { youTubeVideoId } from "@/features/autumn/youtube-videos";
import { Avatar } from "./avatar";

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

function BrandLogo({ brand, url }: { brand: string; url: string | null }) {
  const host = hostOf(url);
  const [failed, setFailed] = useState(false);
  if (host && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`https://www.google.com/s2/favicons?domain=${host}&sz=64`}
        alt=""
        aria-hidden
        className="size-7 shrink-0 rounded-md object-contain"
        onError={() => setFailed(true)}
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-foreground/[0.06] text-[12px] font-semibold">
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

function PlayBadge() {
  return (
    <span className="grid size-10 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm transition-transform duration-150 group-hover:scale-105">
      <Play className="ml-0.5 size-4 fill-current" />
    </span>
  );
}

// The sponsored video itself. YouTube and Instagram posts play on the
// card when clicked; anything else links out.
function PostVideo({ post }: { post: SponsoredPost }) {
  const [playing, setPlaying] = useState(false);
  const videoId = youTubeVideoId(post.url);
  const instagramPath = instagramPostPath(post.url);
  const label = `Play ${post.title ?? "sponsored video"}`;
  const frame = "w-full rounded-lg bg-foreground/[0.06]";

  if (videoId !== null) {
    if (playing) {
      return (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`}
          title={post.title ?? "Sponsored video"}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          className={`aspect-video ${frame}`}
        />
      );
    }
    return (
      <button
        type="button"
        onClick={() => setPlaying(true)}
        aria-label={label}
        className={`group relative block aspect-video cursor-pointer overflow-hidden focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none ${frame}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="size-full object-cover"
        />
        <span className="absolute inset-0 grid place-items-center bg-black/0 transition-colors duration-150 group-hover:bg-black/15">
          <PlayBadge />
        </span>
      </button>
    );
  }

  if (instagramPath !== null) {
    if (playing) {
      return (
        <iframe
          src={`https://www.instagram.com/${instagramPath}/embed/`}
          title={post.title ?? "Sponsored reel"}
          allow="autoplay; encrypted-media"
          className={`h-[34rem] ${frame}`}
        />
      );
    }
    return (
      <button
        type="button"
        onClick={() => setPlaying(true)}
        aria-label={label}
        className={`group relative grid aspect-video cursor-pointer place-items-center transition-colors duration-150 hover:bg-foreground/[0.09] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none ${frame}`}
      >
        <span className="flex flex-col items-center gap-2">
          <PlayBadge />
          <span className="text-[12px] text-foreground/55">Instagram reel</span>
        </span>
      </button>
    );
  }

  return post.url ? (
    <OutLink href={post.url}>Open on {hostOf(post.url) ?? "source"}</OutLink>
  ) : (
    <p className="text-[12px] text-foreground/40">No link to the post.</p>
  );
}

// Small picks under the big video.
function PostThumbs({
  posts,
  selected,
  onSelect,
}: {
  posts: SponsoredPost[];
  selected: number;
  onSelect: (index: number) => void;
}) {
  return (
    <ul className="grid grid-cols-3 gap-2">
      {posts.map((post, index) => {
        const videoId = youTubeVideoId(post.url);
        const isSelected = index === selected;
        return (
          <li key={post.url ?? `${post.creator.name}-${index}`}>
            <button
              type="button"
              onClick={() => onSelect(index)}
              aria-label={`Show ${post.creator.name ?? "post"}: ${post.title ?? "sponsored post"}`}
              aria-pressed={isSelected}
              className={`relative block aspect-video w-full cursor-pointer overflow-hidden rounded-md bg-foreground/[0.06] transition-opacity duration-150 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none active:scale-[0.97] ${
                isSelected ? "ring-2 ring-brand ring-offset-2 ring-offset-card" : "opacity-55 hover:opacity-100"
              }`}
            >
              {videoId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="size-full object-cover"
                />
              ) : (
                <span className="grid size-full place-items-center text-[11px] text-foreground/55">
                  {post.platform ?? hostOf(post.url) ?? "Post"}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function SelectedPost({
  post,
  busy,
  onIntro,
}: {
  post: SponsoredPost;
  busy: boolean;
  onIntro: (post: SponsoredPost) => void;
}) {
  const creator = post.creator;
  const name = creator.name ?? "Unknown creator";
  const meta: string[] = [];
  for (const part of [creator.audience, post.date]) {
    if (part) meta.push(part);
  }
  return (
    <div className="flex flex-col gap-3">
      <PostVideo post={post} />
      {post.title ? (
        <p className="line-clamp-2 text-[14px] leading-snug font-medium">{post.title}</p>
      ) : null}
      <div className="flex items-center gap-3">
        <Avatar id={creator.profileUrl ?? name} name={name} profileUrl={creator.profileUrl} size={32} />
        <div className="flex min-w-0 flex-1 flex-col">
          {creator.profileUrl ? (
            <a
              href={creator.profileUrl}
              target="_blank"
              rel="noreferrer"
              className="truncate text-[13px] font-medium underline-offset-2 hover:underline"
            >
              {name}
            </a>
          ) : (
            <p className="truncate text-[13px] font-medium">{name}</p>
          )}
          {meta.length > 0 ? (
            <p className="truncate text-[12px] text-foreground/45 tabular-nums">{meta.join(" · ")}</p>
          ) : null}
        </div>
        <button
          type="button"
          disabled={busy || !creator.name}
          onClick={() => onIntro(post)}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-[12px] font-medium text-brand-foreground transition-[opacity,transform] duration-150 hover:bg-brand/90 active:scale-[0.97] disabled:cursor-default disabled:opacity-40"
        >
          <RouteIcon className="size-3.5" />
          Ask for an intro
        </button>
      </div>
    </div>
  );
}

function BrandCard({
  deal,
  index,
  busy,
  onIntro,
  onPitch,
}: {
  deal: BrandDeal;
  index: number;
  busy: boolean;
  onIntro: (deal: BrandDeal, post: SponsoredPost) => void;
  onPitch: (deal: BrandDeal) => void;
}) {
  const brand = deal.brand ?? "Unnamed brand";
  const contact = deal.contact;
  const [selected, setSelected] = useState(0);
  const post = deal.posts[selected] ?? deal.posts[0];
  return (
    <motion.article
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, delay: index * 0.04, ease: EASE }}
      className="flex flex-col gap-5 rounded-[10px] bg-card p-5"
    >
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <BrandLogo brand={brand} url={deal.brandUrl} />
          <h2 className="truncate text-[17px] font-semibold tracking-tight">{brand}</h2>
          {deal.brandUrl ? (
            <span className="ml-auto">
              <OutLink href={deal.brandUrl}>{hostOf(deal.brandUrl)}</OutLink>
            </span>
          ) : null}
        </div>
        {deal.fitReason ? (
          <p className="line-clamp-2 text-[13px] leading-relaxed text-foreground/55">
            {deal.fitReason}
          </p>
        ) : null}
      </header>

      <section className="flex flex-col gap-3">
        <SectionLabel>Creators they paid</SectionLabel>
        {post ? (
          <>
            {/* The key resets the player when another post is picked. */}
            <SelectedPost
              key={post.url ?? selected}
              post={post}
              busy={busy}
              onIntro={(chosen) => onIntro(deal, chosen)}
            />
            {deal.posts.length > 1 ? (
              <PostThumbs posts={deal.posts} selected={selected} onSelect={setSelected} />
            ) : null}
          </>
        ) : (
          <p className="text-[13px] text-foreground/40">No sponsored posts found.</p>
        )}
      </section>

      <section className="mt-auto flex flex-col gap-3">
        <SectionLabel>Or pitch directly</SectionLabel>
        <div className="flex items-center gap-3">
          <div className="flex min-w-0 flex-1 flex-col">
            {contact.name ? (
              contact.profileUrl ? (
                <a
                  href={contact.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-[13px] font-medium underline-offset-2 hover:underline"
                >
                  {contact.name}
                </a>
              ) : (
                <p className="truncate text-[13px] font-medium">{contact.name}</p>
              )
            ) : (
              <p className="text-[13px] text-foreground/40">No named contact</p>
            )}
            {contact.role ? (
              <p className="truncate text-[12px] text-foreground/45">{contact.role}</p>
            ) : null}
          </div>
          {deal.creatorProgramUrl ? (
            <OutLink href={deal.creatorProgramUrl}>Program</OutLink>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => onPitch(deal)}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-medium text-foreground/70 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--foreground)_12%,transparent)] transition-[background-color,transform] duration-150 hover:bg-foreground/[0.04] hover:text-foreground active:scale-[0.97] disabled:cursor-default disabled:opacity-40"
          >
            <PenLine className="size-3.5" />
            Draft pitch
          </button>
        </div>
      </section>
    </motion.article>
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
  return (
    <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pt-1 pb-6">
      {output.niche ? (
        <p className="line-clamp-2 max-w-[70ch] shrink-0 text-[13px] text-foreground/55">
          Matched to what you make: <span className="text-foreground/85">{output.niche}</span>
        </p>
      ) : null}
      <div className="grid shrink-0 grid-cols-[repeat(auto-fill,minmax(22rem,1fr))] gap-4">
        {output.brands.map((deal, index) => (
          <BrandCard
            key={`${deal.brand}-${index}`}
            deal={deal}
            index={index}
            busy={busy}
            onIntro={(chosen, post) => {
              const who = post.creator.profileUrl
                ? `${post.creator.name} (${post.creator.profileUrl})`
                : post.creator.name;
              onSend(
                `Find me a warm route to ${who}. They made a sponsored post for ${chosen.brand}, and I'd like them to introduce me to ${chosen.brand}.`,
              );
            }}
            onPitch={(chosen) =>
              onSend(
                `Draft my pitch to ${chosen.contact.name ?? chosen.brand} at ${chosen.brand}.`,
              )
            }
          />
        ))}
      </div>
    </div>
  );
}
