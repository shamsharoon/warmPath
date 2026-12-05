// The Autumn question behind find_brand_deals. No imports, so the probe
// script (scripts/probe-brand-deals.mjs) can load it with plain Node and
// ask Autumn exactly what the agent tool asks.

export const BRAND_DEAL_COLUMNS = {
  creator_niche: {
    type: "str",
    description:
      "What the creator makes, in a few words, from their public content. Same value on every row.",
  },
  brand_name: { type: "str", description: "Brand name." },
  brand_url: { type: "url", description: "Brand website." },
  sponsorship_evidence: {
    type: "str",
    description:
      "One sentence naming a specific recent paid partnership or sponsored post between this brand and a creator in the same niche: who, what, when.",
  },
  sponsorship_url: {
    type: "url",
    description:
      "Direct public URL of that sponsored video, post, or article. Must be a real page, not a search result.",
  },
  sponsored_creator: {
    type: "str",
    description: "Name or handle of the creator in that partnership.",
  },
  creator_program_url: {
    type: "url",
    description:
      "The brand's creator, ambassador, affiliate, or influencer program page, if one exists.",
  },
  contact_name: {
    type: "str",
    description:
      "Full name of the person at the brand who runs creator, influencer, or partnership marketing. Must be a real named person with a public profile.",
  },
  contact_profile_url: {
    type: "url",
    description: "That person's public profile URL: LinkedIn, then X, then personal site.",
  },
  contact_role: { type: "str", description: "That person's job title at the brand." },
  fit_reason: {
    type: "str",
    description:
      "One sentence on why this creator fits this brand, using the creator's actual content and the brand's past campaigns.",
  },
} as const;

export const BRAND_DEAL_COLUMN_NAMES = Object.keys(BRAND_DEAL_COLUMNS);

export type BrandDealBriefInput = {
  creator: { name: string | null; profileUrl: string | null; hint?: string | null };
  niche: string | null;
  audience: string | null;
  maxBrands: number;
};

export function buildBrandDealPrompt(input: BrandDealBriefInput): string {
  const { creator, niche, audience, maxBrands } = input;
  let who = creator.name ?? creator.profileUrl ?? "unknown";
  if (creator.name && creator.profileUrl) {
    who = `${creator.name} (${creator.profileUrl})`;
  }
  if (creator.hint) {
    who = `${who}, ${creator.hint}`;
  }
  const lines = [`The creator is ${who}.`];

  if (niche) {
    lines.push(`They make ${niche} content.`);
  } else {
    lines.push(
      "First work out what content they make from their public profiles and posts (YouTube, TikTok, Instagram, X, LinkedIn, newsletter, Stan store).",
    );
  }
  if (audience) {
    lines.push(`Their audience: ${audience}.`);
  }
  lines.push(
    `Find up to ${maxBrands} distinct brands that have paid creators in this niche in the last two years and would plausibly sponsor this creator.`,
    "Prefer brands that work with small and mid-size creators, not only celebrities.",
    "Only include a brand when you can cite a specific past creator partnership.",
    "For each brand, find the named person who runs creator, influencer, or partnership marketing there, with their public profile.",
    "Do not rank the brands.",
  );
  return lines.join("\n");
}
