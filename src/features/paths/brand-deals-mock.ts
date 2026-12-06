import type { BrandDealsOutput } from "./brand-deals";
import mock from "./brand-deals-mock.json";

// Hardcoded brand deals for design work. With NEXT_PUBLIC_MOCK_BRAND_DEALS=true
// in .env.local, "Find brand deals for me" shows these at once: no agent,
// no research, no credits. Real results from a run for Shams, with one dead
// Instagram link swapped for one that plays.

export const MOCK_BRAND_DEALS_ON = process.env.NEXT_PUBLIC_MOCK_BRAND_DEALS === "true";

export const MOCK_BRAND_DEALS: BrandDealsOutput = { ...mock, fromSaved: true };

export const BRAND_DEALS_ASK = "Find brand deals for me";
