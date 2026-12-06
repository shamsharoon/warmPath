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
        className="size-8 shrink-0 rounded-lg bg-foreground/[0.06] object-contain p-1"
        onError={() => setFailed(true)}
        referrerPolicy="no-referrer"
      />
    );
  }
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-foreground/[0.06] text-[13px] font-semibold">
      {brand[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-[12px] font-medium text-muted-foreground">{children}</p>;
}

function OutLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex w-fit items-center gap-1 text-[12px] text-brand underline-offset-2 hover:underline"
    >
      {children}
      <ArrowUpRight className="size-3" />
    </a>
  );
}

// The sponsored video itself. YouTube posts show their thumbnail and play
// on the card when clicked; anything else links out.
function PostVideo({ post }: { post: SponsoredPost }) {
  const [playing, setPlaying] = useState(false);
  const videoId = youTubeVideoId(post.url);

  if (videoId === null) {
    return post.url ? (
      <OutLink href={post.url}>Open on {hostOf(post.url) ?? "source"}</OutLink>
    ) : (
      <p className="text-[12px] text-muted-foreground">No link to the post. Verify first.</p>
    );
  }

  if (playing) {
    return (
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1`}
        title={post.title ?? "Sponsored video"}
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        className="aspect-video w-full rounded-xl bg-black"
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      aria-label={`Play ${post.title ?? "sponsored video"}`}
      className="group relative block aspect-video w-full overflow-hidden rounded-xl bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
      />
      <span className="absolute inset-0 grid place-items-center bg-black/10 transition-colors duration-150 group-hover:bg-black/25">
        <span className="grid size-10 place-items-center rounded-full bg-black/70 text-white">
          <Play className="ml-0.5 size-4 fill-current" />
        </span>
      </span>
    </button>
  );
}

// Small picks under the big video. YouTube posts show their thumbnail;
// anything else shows its platform name.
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
              className={`relative block aspect-video w-full overflow-hidden rounded-lg bg-foreground/[0.06] transition-opacity duration-150 focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none ${
                isSelected ? "ring-2 ring-brand" : "opacity-60 hover:opacity-100"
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
                <span className="grid size-full place-items-center text-[11px] font-medium text-muted-foreground">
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
  for (const part of [creator.audience, post.platform, post.date]) {
    if (part) meta.push(part);
  }
  return (
    <div className="flex flex-col gap-2.5">
      <PostVideo post={post} />
      {post.title ? (
        <p className="line-clamp-2 text-[13px] leading-snug font-medium">{post.title}</p>
      ) : null}
      <div className="flex items-center gap-2.5">
        <Avatar id={creator.profileUrl ?? name} name={name} profileUrl={creator.profileUrl} />
        <div className="flex min-w-0 flex-1 flex-col">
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
            <p className="truncate text-[12px] text-muted-foreground">{meta.join(" · ")}</p>
          ) : null}
        </div>
        <button
          type="button"
          disabled={busy || !creator.name}
          onClick={() => onIntro(post)}
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[12px] font-medium text-brand-foreground transition-opacity duration-150 hover:bg-brand/90 disabled:opacity-40"
        >
          <RouteIcon className="size-3" />
          Ask for an intro
        </button>
      </div>
      {post.disclosure ? (
        <p className="line-clamp-2 text-[12px] text-muted-foreground">
          Paid: &ldquo;{post.disclosure}&rdquo;
        </p>
      ) : null}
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
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: index * 0.05, ease: EASE }}
      className="flex flex-col gap-4 rounded-2xl bg-card p-5"
    >
      <header className="flex items-center gap-3">
        <BrandLogo brand={brand} url={deal.brandUrl} />
        <div className="flex min-w-0 flex-col">
          <h2 className="truncate text-[16px] font-semibold tracking-tight">{brand}</h2>
          {hostOf(deal.brandUrl) ? (
            <p className="text-[12px] text-muted-foreground">{hostOf(deal.brandUrl)}</p>
          ) : null}
        </div>
      </header>

      {deal.fitReason ? (
        <p className="text-[13px] leading-relaxed text-foreground/85">{deal.fitReason}</p>
      ) : null}

      <div className="flex flex-col gap-3">
        <Label>Creators they paid</Label>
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
          <p className="text-[13px] text-muted-foreground">No sponsored posts found.</p>
        )}
      </div>

      <div className="mt-auto flex flex-col gap-2 border-t pt-4">
        <Label>Or pitch {brand} directly</Label>
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[13px]">
            {contact.name ? (
              contact.profileUrl ? (
                <a
                  href={contact.profileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {contact.name}
                </a>
              ) : (
                <span className="font-medium">{contact.name}</span>
              )
            ) : (
              <span className="text-muted-foreground">No named contact</span>
            )}
            {contact.role ? <span className="text-muted-foreground">, {contact.role}</span> : null}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => onPitch(deal)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-foreground/[0.06] px-2.5 py-1 text-[12px] font-medium transition-colors duration-150 hover:bg-foreground/[0.1] disabled:opacity-40"
          >
            <PenLine className="size-3" />
            Draft pitch
          </button>
        </div>
        {deal.creatorProgramUrl ? (
          <OutLink href={deal.creatorProgramUrl}>Creator program</OutLink>
        ) : null}
      </div>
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
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pt-1 pb-6">
      {output.niche ? (
        <p className="max-w-[70ch] text-[14px] text-muted-foreground">
          What you make: <span className="text-foreground">{output.niche}</span>
        </p>
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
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
