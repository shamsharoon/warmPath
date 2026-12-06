// What a sponsored post typically pays, from public 2026 rate guides.
// Sources and caveats: docs/research/creator-pay.md. These are typical
// market rates, not what a brand actually paid.

export type TypicalPay = { text: string; basis: string; followers: string };

// "67.7K Followers" → 67700. Null when there's no number.
export function followers(audience: string | null): number | null {
  if (!audience) return null;
  const match = audience.replace(/,/g, "").match(/([\d.]+)\s*([KkMm])?/);
  if (!match) return null;
  let count = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  if (unit === "k") count *= 1_000;
  if (unit === "m") count *= 1_000_000;
  return Number.isFinite(count) ? count : null;
}

type Tier = "nano" | "micro" | "macro" | "mega";

const TIER_LABEL: Record<Tier, string> = {
  nano: "under 10K followers",
  micro: "10K–100K followers",
  macro: "100K–1M followers",
  mega: "1M+ followers",
};

function tierOf(count: number): Tier {
  if (count < 10_000) return "nano";
  if (count < 100_000) return "micro";
  if (count < 1_000_000) return "macro";
  return "mega";
}

// Medians from real rate cards where the guides have them (TikTok,
// Instagram, YouTube small and mid-size); the broad guide ranges otherwise.
const BY_TIER: Record<string, Record<Tier, string>> = {
  TikTok: { nano: "~$225", micro: "~$200", macro: "$1K–$10K", mega: "$10K+" },
  Instagram: { nano: "~$100", micro: "~$450", macro: "$1K–$10K", mega: "$10K+" },
  YouTube: { nano: "~$110", micro: "~$600", macro: "$1K–$10K", mega: "$10K+" },
};

// Null unless we know the platform and the creator's follower count: a
// flat "any size" number would show the same price for everyone.
export function typicalPay(platform: string | null, audience: string | null): TypicalPay | null {
  if (!platform || !BY_TIER[platform]) return null;
  const count = followers(audience);
  if (count === null) return null;
  const tier = tierOf(count);
  return {
    text: BY_TIER[platform][tier],
    basis: `Typical ${platform} sponsored post, ${TIER_LABEL[tier]}`,
    followers: compact(count),
  };
}

function compact(count: number): string {
  if (count >= 1_000_000) return `${trim(count / 1_000_000)}M`;
  if (count >= 1_000) return `${trim(count / 1_000)}K`;
  return String(count);
}

function trim(value: number): string {
  return value.toFixed(1).replace(/\.0$/, "");
}

// Public affiliate or referral terms per brand. Sponsored-post fees are
// private; these are what a creator can see before talking to anyone.
const PROGRAMS: Record<string, string> = {
  wealthsimple: "Affiliates: up to C$1,250 per new client",
  notion: "Affiliates: up to $50 per signup + 20% of year one",
  shopify: "Collabs: each store sets its own commission",
  intuit: "Affiliates: about 15% (TurboTax), 10% (QuickBooks)",
  scotiabank: "Affiliates: about C$99 per approved card",
  "staples canada": "Affiliates: about 0.4–3% of sales",
};

export function brandProgram(brand: string | null): string | null {
  if (!brand) return null;
  return PROGRAMS[brand.trim().toLowerCase()] ?? null;
}
