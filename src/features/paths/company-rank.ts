// How strong a company is on someone's record, for ordering the people you
// know (graph-live.ts, rankContacts). Well-known tech companies count most,
// then strong tech and startups, then banks, finance and consulting. Any
// other named employer still counts a little. Names match as whole words.

const TIERS: { score: number; names: string[] }[] = [
  {
    score: 4,
    names: [
      "google", "alphabet", "deepmind", "meta", "facebook", "instagram", "apple", "microsoft",
      "amazon", "aws", "netflix", "nvidia", "openai", "anthropic", "stripe", "tesla", "spacex",
      "airbnb", "uber", "databricks", "palantir", "figma", "notion", "linear", "vercel",
      "scale ai", "ramp", "jane street", "citadel", "two sigma", "hudson river trading",
      "shopify", "cohere", "mistral", "perplexity", "anysphere", "cursor", "coinbase",
      "robinhood", "snowflake", "x.ai", "xai", "waymo", "bloomberg",
    ],
  },
  {
    score: 3,
    names: [
      "wealthsimple", "composio", "nous research", "slack", "atlassian", "adobe", "oracle",
      "salesforce", "ibm", "intel", "amd", "qualcomm", "linkedin", "twitter", "snap",
      "pinterest", "spotify", "dropbox", "doordash", "instacart", "lyft", "block", "square",
      "plaid", "brex", "twilio", "cloudflare", "datadog", "mongodb", "elastic", "github",
      "gitlab", "hubspot", "faire", "1password", "clio", "ada", "wattpad", "cerebras",
      "hugging face", "replit", "supabase", "retool", "mercury", "deel", "rippling",
      "y combinator", "riipen", "tiktok", "bytedance", "samsung", "sap", "intuit", "paypal",
    ],
  },
  {
    score: 2,
    names: [
      "rbc", "royal bank", "td", "scotiabank", "bmo", "cibc", "national bank", "fidelity",
      "goldman sachs", "jpmorgan", "jp morgan", "morgan stanley", "capital one", "blackrock",
      "deloitte", "accenture", "kpmg", "pwc", "ey", "mckinsey", "bcg", "bain", "manulife",
      "sun life", "telus", "rogers", "bell",
    ],
  },
];

const PATTERNS = TIERS.map((tier) => ({
  score: tier.score,
  patterns: tier.names.map(
    (name) =>
      new RegExp(`(^|[^a-z0-9])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`, "i"),
  ),
}));

// 4, 3 or 2 for a listed company, 1 for any other named one, 0 for none.
export function companyScore(company: string | null | undefined): number {
  if (!company?.trim()) return 0;
  for (const tier of PATTERNS) {
    if (tier.patterns.some((pattern) => pattern.test(company))) return tier.score;
  }
  return 1;
}
