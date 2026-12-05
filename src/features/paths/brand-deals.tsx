"use client";

import { ArrowUpRight, PenLine, Route as RouteIcon } from "lucide-react";
import { motion } from "motion/react";
import { useState } from "react";
import type { BrandDeal } from "@/features/autumn/brand-deals-brief";
import { Avatar } from "./avatar";

// The stage for a creator's brand deals: one card per brand, with the
// proof it pays creators like them and the person to reach.

export type BrandDealsOutput = {
  creator: { name: string | null; profileUrl: string };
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

function BrandCard({
  deal,
  index,
  busy,
  onRoute,
  onPitch,
}: {
  deal: BrandDeal;
  index: number;
  busy: boolean;
  onRoute: (deal: BrandDeal) => void;
  onPitch: (deal: BrandDeal) => void;
}) {
  const brand = deal.brand ?? "Unnamed brand";
  const contact = deal.contact;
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

      <div className="flex flex-col gap-1">
        <Label>
          Paid {deal.sponsoredCreator ? deal.sponsoredCreator : "a creator like you"}
        </Label>
        <p className="text-[13px] leading-relaxed text-foreground/85">
          {deal.sponsorshipEvidence ?? "No sponsorship found."}
        </p>
        {deal.sponsorshipUrl ? (
          <OutLink href={deal.sponsorshipUrl}>{hostOf(deal.sponsorshipUrl) ?? "Source"}</OutLink>
        ) : (
          <p className="text-[12px] text-muted-foreground">No link to the post yet. Verify before pitching.</p>
        )}
      </div>

      {deal.fitReason ? (
        <div className="flex flex-col gap-1">
          <Label>Why you fit</Label>
          <p className="text-[13px] leading-relaxed">{deal.fitReason}</p>
        </div>
      ) : null}

      <div className="mt-auto flex flex-col gap-3 border-t pt-4">
        {contact.name ? (
          <div className="flex items-center gap-2.5">
            <Avatar
              id={contact.profileUrl ?? contact.name}
              name={contact.name}
              profileUrl={contact.profileUrl}
            />
            <div className="flex min-w-0 flex-col">
              <p className="truncate text-[14px] font-medium">{contact.name}</p>
              <p className="truncate text-[12px] text-muted-foreground">
                {contact.role ?? "Partnerships"}
              </p>
            </div>
            {contact.profileUrl ? (
              <a
                href={contact.profileUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={`${contact.name}'s profile`}
                className="ml-auto grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"
              >
                <ArrowUpRight className="size-4" />
              </a>
            ) : null}
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">No named contact found.</p>
        )}

        {deal.creatorProgramUrl ? (
          <OutLink href={deal.creatorProgramUrl}>Creator program</OutLink>
        ) : null}

        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy || !contact.name}
            onClick={() => onRoute(deal)}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-[13px] font-medium text-brand-foreground transition-opacity hover:bg-brand/90 disabled:opacity-40"
          >
            <RouteIcon className="size-3.5" />
            Find warm route
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onPitch(deal)}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-foreground/[0.06] px-3 py-1.5 text-[13px] font-medium transition-colors hover:bg-foreground/[0.1] disabled:opacity-40"
          >
            <PenLine className="size-3.5" />
            Draft pitch
          </button>
        </div>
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
  const creator = output.creator.name ?? "you";
  return (
    <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pt-1 pb-6">
      {output.niche ? (
        <p className="max-w-[70ch] text-[14px] text-muted-foreground">
          What {creator} makes: <span className="text-foreground">{output.niche}</span>
        </p>
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
        {output.brands.map((deal, index) => (
          <BrandCard
            key={`${deal.brand}-${index}`}
            deal={deal}
            index={index}
            busy={busy}
            onRoute={(chosen) =>
              onSend(
                `Find a warm route from ${creator} to ${chosen.contact.name} at ${chosen.brand}.`,
              )
            }
            onPitch={(chosen) =>
              onSend(
                `Draft a pitch from ${creator} to ${chosen.contact.name ?? chosen.brand} at ${chosen.brand}.`,
              )
            }
          />
        ))}
      </div>
    </div>
  );
}
