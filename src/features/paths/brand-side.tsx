"use client";

import { PenLine } from "lucide-react";
import { useEffect, useState } from "react";
import type { BrandDeal, SponsoredPost } from "@/features/autumn/brand-deals-brief";
import { youTubeVideoId } from "@/features/autumn/youtube-videos";
import { fetchBrandRoutes, fetchPostPreviews, fetchSavedBrands } from "./actions";
import { Avatar } from "./avatar";
import { BrandChip, PersonPill, PlatformLogo, PostPlayer, PostThumb, SectionLabel } from "./brand-deals";
import type { BrandRoute } from "./brand-routes";
import { followers } from "./creator-pay";

// The brand side of a deal: for one saved brand, the creators it paid and
// creators other brands paid, with the people you know at the brand beside
// them. Built from saved research only; no new Autumn calls.

type Creator = { deal: BrandDeal; post: SponsoredPost; key: string; paidByThis: boolean };

function shortCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K`;
  return String(count);
}

function monthYear(date: string | null): string | null {
  if (!date) return null;
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

const CARD = "flex shrink-0 flex-col rounded-[10px] bg-card px-5 pt-4 pb-2";

function CreatorRow({
  creator,
  preview,
  selected,
  open,
  onSelect,
  onToggle,
}: {
  creator: Creator;
  preview: string | null;
  selected: boolean;
  open: boolean;
  onSelect: () => void;
  onToggle: () => void;
}) {
  const { post, deal } = creator;
  const name = post.creator.name ?? "Unknown creator";
  const count = followers(post.creator.audience);
  const bits: string[] = [];
  if (!creator.paidByThis && deal.brand) bits.push(`paid by ${deal.brand}`);
  if (count) bits.push(`${shortCount(count)} followers`);
  const when = monthYear(post.date);
  if (when) bits.push(when);
  if (post.title) bits.push(post.title);
  return (
    <li className="flex flex-col gap-3 py-3">
      <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-4">
        <PostThumb post={post} deal={deal} preview={preview} open={open} onToggle={onToggle} />
        <button
          type="button"
          onClick={onSelect}
          aria-pressed={selected}
          className={`-mx-2 flex min-w-0 cursor-pointer flex-col gap-1 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 ${
            selected ? "bg-brand/[0.08]" : "hover:bg-foreground/[0.04]"
          }`}
        >
          <span className="flex min-w-0 items-center gap-2">
            <Avatar id={post.creator.profileUrl ?? name} name={name} profileUrl={post.creator.profileUrl} size={22} />
            <span className="truncate text-[14px] font-medium">{name}</span>
            <PlatformLogo platform={post.platform} url={post.url} className="size-3.5" />
          </span>
          <span className="line-clamp-1 text-[12px] text-foreground/55">{bits.join(" · ")}</span>
        </button>
      </div>
      {open ? <PostPlayer post={post} /> : null}
    </li>
  );
}

// People you know at the brand, warmest first, then its partnerships contact.
function SendThrough({ routes, deal }: { routes: BrandRoute[]; deal: BrandDeal }) {
  const seen = new Set<string>();
  const people: BrandRoute[] = [];
  for (const route of routes) {
    if (route.kind === "creator" || seen.has(route.via.profileUrl)) continue;
    seen.add(route.via.profileUrl);
    people.push(route);
  }
  return (
    <div className="flex flex-col gap-3">
      {people.map((route, index) => (
        <div key={route.via.profileUrl} className="flex flex-col items-start gap-0.5">
          {index === 0 ? (
            <span className="pl-1 text-[10px] font-semibold tracking-wide text-brand uppercase">Warmest</span>
          ) : null}
          <PersonPill
            name={route.via.name}
            profileUrl={route.via.profileUrl}
            linkedinUrl={route.via.linkedinUrl}
            photoUrl={route.via.photoUrl}
            note={route.kind === "worked_there" ? "ex" : route.through ? `via ${route.through.name.split(" ")[0]}` : null}
          />
          {route.detail ? <span className="pl-1 text-[11px] text-foreground/45">{route.detail}</span> : null}
        </div>
      ))}
      {deal.contact.name ? (
        <div className="flex flex-col items-start gap-0.5">
          <PersonPill
            name={deal.contact.name}
            profileUrl={deal.contact.profileUrl}
            linkedinUrl={deal.contact.profileUrl}
            photoUrl={deal.contact.photoUrl}
          />
          <span className="pl-1 text-[11px] text-foreground/45">runs creator deals</span>
        </div>
      ) : null}
      {people.length === 0 && !deal.contact.name ? (
        <span className="text-[13px] text-foreground/40">No one you know here yet.</span>
      ) : null}
    </div>
  );
}

// The message Path drafts: from the brand to the chosen creator.
function outreachAsk(creator: Creator, brand: string): string {
  const { post, deal } = creator;
  const who = post.creator.profileUrl ? `${post.creator.name} (${post.creator.profileUrl})` : post.creator.name;
  const proof = post.title ? `"${post.title}" for ${deal.brand}` : `a paid post for ${deal.brand}`;
  return `Draft my pitch to ${who} for a paid post with ${brand}. They made ${proof}${post.url ? ` (${post.url})` : ""}.`;
}

export function BrandSide({ busy, onSend }: { busy: boolean; onSend: (message: string) => void }) {
  const [brands, setBrands] = useState<BrandDeal[] | null>(null);
  const [brandIndex, setBrandIndex] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [routes, setRoutes] = useState<BrandRoute[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    fetchSavedBrands().then(async (saved) => {
      if (cancelled) return;
      setBrands(saved);
      const input = saved.map((deal) => ({ brand: deal.brand, brandUrl: deal.brandUrl, contact: deal.contact }));
      const urls: string[] = [];
      for (const deal of saved) {
        for (const post of deal.posts) {
          if (post.url && youTubeVideoId(post.url) === null) urls.push(post.url);
        }
      }
      const [foundRoutes, foundPreviews] = await Promise.all([fetchBrandRoutes(input), fetchPostPreviews(urls)]);
      if (cancelled) return;
      setRoutes(foundRoutes);
      setPreviews(foundPreviews);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (brands === null) {
    return <p className="px-6 py-4 text-[13px] text-foreground/40">Loading your saved brands…</p>;
  }
  if (brands.length === 0) {
    return (
      <p className="px-6 py-4 text-[13px] text-foreground/55">
        No saved brands yet. Ask Path to find brand deals for you first.
      </p>
    );
  }

  const deal = brands[Math.min(brandIndex, brands.length - 1)];
  const brand = deal.brand ?? "this brand";
  const paid: Creator[] = deal.posts.map((post, index) => ({ deal, post, key: `own-${index}`, paidByThis: true }));
  const paidNames = new Set(paid.map((creator) => creator.post.creator.name));
  const others: Creator[] = [];
  brands.forEach((other, otherIndex) => {
    if (other === deal) return;
    other.posts.forEach((post, index) => {
      if (paidNames.has(post.creator.name)) return;
      others.push({ deal: other, post, key: `other-${otherIndex}-${index}`, paidByThis: false });
    });
  });
  const all = [...paid, ...others];
  const selected = all.find((creator) => creator.key === selectedKey) ?? paid[0] ?? all[0];
  const brandRoutes = routes.filter((route) => route.brand === deal.brand);

  function rows(list: Creator[]) {
    return (
      <ul className="flex flex-col divide-y divide-foreground/[0.07]">
        {list.map((creator) => (
          <CreatorRow
            key={creator.key}
            creator={creator}
            preview={creator.post.url ? (previews[creator.post.url] ?? null) : null}
            selected={creator.key === selected?.key}
            open={openKey === creator.key}
            onSelect={() => setSelectedKey(creator.key)}
            onToggle={() => setOpenKey(openKey === creator.key ? null : creator.key)}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pt-1 pb-6">
      <div className="flex shrink-0 flex-wrap gap-1.5">
        {brands.map((entry, index) => (
          <BrandChip
            key={`${entry.brand}-${index}`}
            label={entry.brand ?? "Unnamed"}
            deal={entry}
            on={entry === deal}
            onClick={() => {
              setBrandIndex(index);
              setSelectedKey(null);
              setOpenKey(null);
            }}
          />
        ))}
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <section className={CARD}>
          <SectionLabel>Creators {brand} paid</SectionLabel>
          {rows(paid)}
          {others.length > 0 ? (
            <>
              <div className="pt-3">
                <SectionLabel>Paid by other brands</SectionLabel>
              </div>
              {rows(others)}
            </>
          ) : null}
        </section>

        <section className={`${CARD} gap-3 pb-4 lg:sticky lg:top-0`}>
          <SectionLabel>Send it through</SectionLabel>
          <SendThrough routes={brandRoutes} deal={deal} />
          {selected ? (
            <div className="flex flex-col gap-2 border-t border-foreground/[0.07] pt-3">
              <p className="text-[12px] text-foreground/55">
                Reach out to <span className="font-medium text-foreground">{selected.post.creator.name}</span>
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => onSend(outreachAsk(selected, brand))}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-full bg-brand px-3 py-1.5 text-[13px] font-medium whitespace-nowrap text-brand-foreground shadow-sm transition-[background-color,transform] duration-150 hover:bg-brand/90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <PenLine className="size-3.5" />
                Draft the outreach
              </button>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
