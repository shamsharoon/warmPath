import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import {
  BRAND_DEAL_COLUMN_NAMES,
  BRAND_DEAL_COLUMNS,
  hasBrandDetails,
  isCompleteBrandRow,
  brandDealsFromRawRows,
  buildBrandDealPrompt,
  buildNamedBrandPrompt,
  buildNetworkBrandPrompt,
  NAMED_POSTS_PER_BRAND,
  NETWORK_POSTS_PER_BRAND,
  POSTS_PER_BRAND,
  upgradeSavedDeals,
  type BrandDeal,
  type SavedBrandDeals,
} from "@/features/autumn/brand-deals-brief";
import type { AutumnRow } from "@/features/autumn/types";
import { researching, researchWithProgress, type PreviewItem } from "../lib/autumn-run";
import { meOrSignedIn, signedInUser, signedInUserId } from "../lib/me";
import { resolvePerson, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

// Finds brand deals the user can actually get into. The brands come from
// their network: the companies people they know work or worked at.
// Research checks which of those pay creators, with real sponsored posts,
// the creator program and the partnerships contact. The stage then shows
// the person the user knows there first. With no network yet, it falls
// back to brands that sponsor the user's niche.
// Saved deals are reused, so asking again costs nothing. Research is also
// shared between users (table brand_research): a brand anyone researched
// before is not researched again.

// Five brands with one post each keeps network research near a minute.
// Later searches reuse the shared research, so they are instant.
const MAX_NETWORK_BRANDS = 5;
// Research stops at these caps and keeps what it found. Measured on a new
// brand (Notion, 2026-12-05): first row at 68s, second at 90s. The caps
// leave room for a slow brand to still return something. Brands need longer
// than the 90s other searches get: at 90s Nike came back empty
// (2026-12-06). After 45s any filled brand is enough (autumn-run.ts).
const NAMED_MAX_MS = 120_000;
const NETWORK_MAX_MS = 150_000;
const MAX_RESEARCH_MS = 3 * 60_000;

// The chat's live list while research runs: one line per brand found so
// far, with the contact or how many paid posts.
function brandPreview(rows: AutumnRow[]): PreviewItem[] {
  const found = brandDealsFromRawRows(rows.map((row) => row.raw));
  const items: PreviewItem[] = [];
  for (const deal of found.brands) {
    if (deal.brand === null) {
      continue;
    }
    let detail: string | null = null;
    if (deal.contact.name !== null) {
      detail = deal.contact.name;
    } else if (deal.posts.length > 0) {
      detail = `${deal.posts.length} paid post${deal.posts.length === 1 ? "" : "s"}`;
    }
    items.push({ title: deal.brand, detail });
  }
  return items;
}

function sameBrand(a: string | null, b: string): boolean {
  return a !== null && a.trim().toLowerCase() === b.trim().toLowerCase();
}

function hasBrand(deals: BrandDeal[], name: string): boolean {
  for (const deal of deals) {
    if (sameBrand(deal.brand, name)) {
      return true;
    }
  }
  return false;
}

// New research first, then saved brands it didn't cover, so brands the
// user named in chat survive a later network search.
function mergeBrands(saved: BrandDeal[], found: BrandDeal[]): BrandDeal[] {
  const merged: BrandDeal[] = [...found];
  for (const deal of saved) {
    if (!hasBrand(found, deal.brand ?? "")) {
      merged.push(deal);
    }
  }
  return merged;
}

// Pairs each researched name with the brand Autumn returned for it, or
// null when it returned none. Autumn sometimes writes a name slightly
// differently ("Wealthsimple Inc."): with one name left and one brand
// left, they are paired. Other brands it returned keep their own name.
function pairFound(names: string[], found: BrandDeal[]): { name: string; deal: BrandDeal | null }[] {
  const pairs: { name: string; deal: BrandDeal | null }[] = [];
  const used = new Set<BrandDeal>();
  const unpaired: string[] = [];
  for (const name of names) {
    let match: BrandDeal | null = null;
    for (const deal of found) {
      if (!used.has(deal) && sameBrand(deal.brand, name)) {
        match = deal;
        break;
      }
    }
    if (match === null) {
      unpaired.push(name);
      continue;
    }
    used.add(match);
    pairs.push({ name, deal: match });
  }
  const leftover: BrandDeal[] = [];
  for (const deal of found) {
    if (!used.has(deal)) {
      leftover.push(deal);
    }
  }
  if (unpaired.length === 1 && leftover.length === 1) {
    leftover[0].brand = unpaired[0];
    pairs.push({ name: unpaired[0], deal: leftover[0] });
    return pairs;
  }
  for (const name of unpaired) {
    pairs.push({ name, deal: null });
  }
  for (const deal of leftover) {
    if (deal.brand !== null) {
      pairs.push({ name: deal.brand, deal });
    }
  }
  return pairs;
}

// Saved brands that match the names, in the order they were named.
function pickBrands(deals: BrandDeal[], names: string[]): BrandDeal[] {
  const picked: BrandDeal[] = [];
  for (const name of names) {
    for (const deal of deals) {
      if (sameBrand(deal.brand, name)) {
        picked.push(deal);
      }
    }
  }
  return picked;
}

export default defineWorkflowTool({
  description:
    "Find brand deals for the signed-in user, who is the creator. When the user names brands ('who do I talk to for a deal at Wealthsimple'), pass them as `brands`: research then covers only those, with the partnerships contact, the program and creators the brand paid. Otherwise the brands come from their network: companies people they know work or worked at, checked for paying creators, with real sponsored posts, the creator program and the partnerships contact. The stage shows who the user knows at each brand. Uses the deals saved on this login when there are some (free). Otherwise researches with Autumn (several minutes, about 120 credits) and saves them. Afterwards, offer to draft the ask to the person they know at the brand.",
  inputSchema: z.object({
    me: personInputSchema
      .optional()
      .describe("Leave out: the signed-in user's profile is used. Only pass a name if they have no profile."),
    niche: z
      .string()
      .optional()
      .describe(
        "What the user makes, in their words: 'running and marathon training'. Leave out if unknown: the research works it out.",
      ),
    audience: z
      .string()
      .optional()
      .describe("Platform and size if the user said: '12k on TikTok'."),
    maxBrands: z
      .number()
      .int()
      .min(1)
      .max(10)
      .default(4)
      .describe("How many brands to look for."),
    brands: z
      .array(z.string().min(1))
      .max(5)
      .optional()
      .describe(
        "Brands the user named, as they wrote them: ['Wealthsimple']. Leave out to find brands from their network.",
      ),
    brandDomains: z
      .array(z.string())
      .optional()
      .describe(
        "With brands: each brand's main website domain, in the same order: ['palantir.com']. Shown as its logo. Always pass it when you know it.",
      ),
    refresh: z
      .boolean()
      .default(false)
      .describe("Research again even if saved deals exist. Costs credits."),
  }),
  async *task({ me, niche, audience, maxBrands, brands, brandDomains, refresh }, ctx) {
    "use workflow";
    const userId = signedInUserId(ctx.session);
    if (userId === null) {
      throw new Error("Brand deals are for the signed-in user. Sign in to Warm Path first.");
    }

    const named = brands ?? [];
    if (named.length > 0) {
      const result = yield* findNamedBrands(userId, named, refresh, me, ctx);
      return { ...result, brands: withDomains(result.brands, named, brandDomains ?? []) };
    }

    const saved = await loadSaved(userId);
    if (!refresh) {
      // Saves from before brands came from the network (no source) are
      // researched again.
      if (saved !== null && saved.source !== undefined) {
        const upgraded = upgradeSavedDeals(saved);
        return { fromSaved: true, ...upgraded, brands: await withLatest(upgraded.brands) };
      }
    }

    yield researching("Finding brands in your network");
    // Who the user is comes from their /profile, like route search.
    const resolved = await resolvePerson(meOrSignedIn(ctx, me), ctx.abortSignal);
    const requesterUrl = signedInUser(ctx)?.profileUrl ?? resolved.profileUrl;
    const companies = await pickNetworkBrands(requesterUrl);

    const fromNetwork = companies.length > 0;
    if (fromNetwork) {
      return yield* findNetworkBrands(userId, companies, refresh, saved, resolved, ctx);
    }
    const prompt = buildBrandDealPrompt({
          creator: { ...resolved, hint: me?.hint ?? null },
          niche: niche ?? null,
          audience: audience ?? null,
          maxBrands,
        });
    const run = yield* researchWithProgress(
      {
        start: {
          prompt,
          schema: BRAND_DEAL_COLUMNS,
          schemaOrder: BRAND_DEAL_COLUMN_NAMES,
          targetCount: maxBrands * POSTS_PER_BRAND,
        },
        maxMs: MAX_RESEARCH_MS,
      },
      ctx.abortSignal,
      brandPreview,
    );

    const found = brandDealsFromRawRows(run.rows.map((row) => row.raw));
    const foundBrands = await withYouTubeDetails(found.brands);
    await saveShared(pairFound([], foundBrands), run.taskId);
    const deals: SavedBrandDeals = {
      source: "niche",
      niche: niche ?? found.niche,
      autumnTaskId: run.taskId,
      brands: mergeBrands(saved === null ? [] : upgradeSavedDeals(saved).brands, foundBrands),
    };
    const saveErrors = await saveDeals(userId, resolved, deals);
    return {
      creator: resolved,
      fromSaved: false,
      creditsUsed: run.creditsUsed,
      timedOut: run.timedOut,
      ...deals,
      saveErrors,
    };
  },
});

type TaskContext = Parameters<typeof meOrSignedIn>[0] & { abortSignal: AbortSignal };

type Shared = Record<string, BrandDeal>;

// Names with nothing saved, so Autumn has to research them.
function stillMissing(names: string[], shared: Shared): string[] {
  const missing: string[] = [];
  for (const name of names) {
    if (!(brandKeyOf(name) in shared)) {
      missing.push(name);
    }
  }
  return missing;
}

function brandKeyOf(name: string): string {
  return name.trim().toLowerCase();
}

// Saved deals for these names, in the order they were named.
function fromShared(names: string[], shared: Shared): BrandDeal[] {
  const deals: BrandDeal[] = [];
  for (const name of names) {
    const deal = shared[brandKeyOf(name)];
    if (deal) {
      deals.push(deal);
    }
  }
  return deals;
}

type Researched = {
  taskId: string | null;
  creditsUsed: number;
  niche: string | null;
  brands: BrandDeal[];
  timedOut: boolean;
};

const NOT_RESEARCHED: Researched = { taskId: null, creditsUsed: 0, niche: null, brands: [], timedOut: false };

// Researches the names with Autumn and saves each to the shared table,
// including the ones that came back empty, so no one pays for them twice.
// Only brands research found are saved to the shared table.
async function* research(
  names: string[],
  prompt: string,
  postsPerBrand: number,
  maxMs: number,
  ctx: TaskContext,
) {
  if (names.length === 0) {
    return NOT_RESEARCHED;
  }
  const run = yield* researchWithProgress(
    {
      start: {
        prompt,
        schema: BRAND_DEAL_COLUMNS,
        schemaOrder: BRAND_DEAL_COLUMN_NAMES,
        targetCount: names.length * postsPerBrand,
      },
      // Return once there is a filled row per brand (a contact or a post):
      // later rows only add posts, and each takes about 20s more.
      enough: names.length,
      isComplete: (row) => isCompleteBrandRow(row.raw),
      maxMs,
    },
    ctx.abortSignal,
    brandPreview,
  );
  const found = brandDealsFromRawRows(run.rows.map((row) => row.raw));
  const brands = await withYouTubeDetails(found.brands);
  const pairs = pairFound(names, brands);
  await saveShared(pairs, run.taskId);
  // A brand cut off before its contact's name or a post is not shown: the
  // agent reports it as not found and offers to search again.
  const kept: BrandDeal[] = [];
  for (const pair of pairs) {
    if (pair.deal !== null && hasBrandDetails(pair.deal)) {
      kept.push(pair.deal);
    }
  }
  const researched: Researched = {
    taskId: run.taskId,
    creditsUsed: run.creditsUsed,
    niche: found.niche,
    brands: kept,
    timedOut: run.timedOut,
  };
  return researched;
}

// Brands the user named in chat. One database query answers every brand
// anyone researched before, free and instant. Only brands with nothing
// saved go to Autumn, and only then is the user's list updated.
async function* findNamedBrands(
  userId: string,
  named: string[],
  refresh: boolean,
  me: z.infer<typeof personInputSchema> | undefined,
  ctx: TaskContext,
) {
  yield researching("Checking saved brand research");
  const shared = refresh ? {} : await loadShared(named);
  const missing = stillMissing(named, shared);
  const cached = fromShared(named, shared);
  if (missing.length === 0) {
    return { fromSaved: true, creditsUsed: 0, niche: null, brands: cached, notFound: [], timedOut: false };
  }

  const resolved = await resolvePerson(meOrSignedIn(ctx, me), ctx.abortSignal);
  const researched = yield* research(
    missing,
    buildNamedBrandPrompt({ creator: resolved, brands: missing }),
    NAMED_POSTS_PER_BRAND,
    NAMED_MAX_MS,
    ctx,
  );

  const added = [...cached, ...researched.brands];
  let saveErrors: string[] = [];
  if (researched.brands.length > 0) {
    // New brands go on the user's list too, so the brand deals page keeps
    // them. A first save has no source, so "find brand deals for me" still
    // researches the user's network later and keeps these.
    const saved = await loadSaved(userId);
    const savedBrands = saved === null ? [] : upgradeSavedDeals(saved).brands;
    const deals: SavedBrandDeals = {
      source: saved?.source,
      niche: saved?.niche ?? researched.niche,
      autumnTaskId: researched.taskId ?? saved?.autumnTaskId ?? "shared",
      brands: mergeBrands(savedBrands, added),
    };
    saveErrors = await saveDeals(userId, resolved, deals);
  }
  const brands = pickBrands(added, named);
  const notFound: string[] = [];
  for (const name of named) {
    if (!hasBrand(brands, name)) {
      notFound.push(name);
    }
  }
  return {
    fromSaved: false,
    creditsUsed: researched.creditsUsed,
    niche: researched.niche,
    brands,
    notFound,
    timedOut: researched.timedOut,
    saveErrors,
  };
}

// Brands from the user's network. Companies anyone researched before come
// from the shared table; only the rest go to Autumn.
async function* findNetworkBrands(
  userId: string,
  companies: string[],
  refresh: boolean,
  saved: SavedBrandDeals | null,
  resolved: ResolvedPerson,
  ctx: TaskContext,
) {
  const shared = refresh ? {} : await loadShared(companies);
  const missing = stillMissing(companies, shared);
  const cached = fromShared(companies, shared);
  const researched = yield* research(
    missing,
    buildNetworkBrandPrompt({ creator: resolved, companies: missing }),
    NETWORK_POSTS_PER_BRAND,
    NETWORK_MAX_MS,
    ctx,
  );
  const deals: SavedBrandDeals = {
    source: "network",
    niche: researched.niche ?? saved?.niche ?? null,
    autumnTaskId: researched.taskId ?? "shared",
    brands: mergeBrands(
      saved === null ? [] : upgradeSavedDeals(saved).brands,
      [...cached, ...researched.brands],
    ),
  };
  const saveErrors = await saveDeals(userId, resolved, deals);
  return {
    creator: resolved,
    fromSaved: missing.length === 0,
    creditsUsed: researched.creditsUsed,
    timedOut: researched.timedOut,
    ...deals,
    saveErrors,
  };
}

// Saved research sometimes has no website, and the page draws the logo
// from it. Fill it from the domains the agent passed, by brand name.
function withDomains(brands: BrandDeal[], names: string[], domains: string[]): BrandDeal[] {
  const filled: BrandDeal[] = [];
  for (const deal of brands) {
    if (deal.brandUrl !== null) {
      filled.push(deal);
      continue;
    }
    let domain: string | undefined;
    for (let i = 0; i < names.length; i += 1) {
      if (sameBrand(deal.brand, names[i])) {
        domain = domains[i];
      }
    }
    if (!domain) {
      filled.push(deal);
      continue;
    }
    const host = domain.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    filled.push({ ...deal, brandUrl: `https://${host}` });
  }
  return filled;
}

// A saved list is a snapshot of one run, often with empty contacts. Each
// brand is swapped for what the database knows now (research plus saved
// contacts and creators), keeping this user's fit reason.
async function withLatest(brands: BrandDeal[]): Promise<BrandDeal[]> {
  const names: string[] = [];
  for (const deal of brands) {
    if (deal.brand !== null) {
      names.push(deal.brand);
    }
  }
  const shared = await loadShared(names);
  const latest: BrandDeal[] = [];
  for (const deal of brands) {
    const found = deal.brand === null ? undefined : shared[brandKeyOf(deal.brand)];
    latest.push(found ? { ...found, fitReason: deal.fitReason } : deal);
  }
  return latest;
}

async function loadShared(names: string[]): Promise<Shared> {
  "use step";
  const { lookupBrandDeals } = await import("@/features/autumn/brand-research");
  const found = await lookupBrandDeals(names);
  const shared: Shared = {};
  if (found.err) {
    return shared;
  }
  for (const [key, deal] of found.val) {
    shared[key] = deal;
  }
  return shared;
}

async function saveShared(pairs: { name: string; deal: BrandDeal | null }[], taskId: string) {
  "use step";
  const { saveBrandResearch } = await import("@/features/autumn/brand-research");
  await saveBrandResearch(pairs, taskId);
}

async function withYouTubeDetails(brands: BrandDeal[]) {
  "use step";
  const { addYouTubeDetails } = await import("@/features/autumn/youtube-videos");
  return addYouTubeDetails(brands);
}

// Companies people the user knows work at, narrowed by a cheap model pass
// to the ones that plausibly pay creators, so research skips the rest.
async function pickNetworkBrands(requesterUrl: string): Promise<string[]> {
  "use step";
  const { networkCompanies } = await import("@/features/paths/brand-routes");
  const { likelySponsors } = await import("@/features/autumn/likely-sponsors");
  const companies = await networkCompanies(requesterUrl);
  return likelySponsors(
    companies.map((entry) => entry.company),
    MAX_NETWORK_BRANDS,
  );
}

async function loadSaved(userId: string): Promise<SavedBrandDeals | null> {
  "use step";
  const { getUserBrandDeals } = await import("@/features/auth/user-brand-deals");
  const found = await getUserBrandDeals(userId);
  return found.ok ? found.val : null;
}

// The full list goes on the signed-in login. Each paid creator and brand
// contact is saved as a person so get_warm_lead can route to them.
async function saveDeals(
  userId: string,
  creator: ResolvedPerson | null,
  deals: SavedBrandDeals,
) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");
  const { saveUserBrandDeals } = await import("@/features/auth/user-brand-deals");
  const saveErrors: string[] = [];

  const savedForUser = await saveUserBrandDeals(userId, deals);
  if (savedForUser.err) {
    saveErrors.push(savedForUser.val.message);
  }

  for (const deal of deals.brands) {
    for (const post of deal.posts) {
      if (post.creator.profileUrl === null) {
        continue;
      }
      const savedCreatorPost = await DB_UTILS.savePersonInfo({
        profileUrl: post.creator.profileUrl,
        name: post.creator.name,
        info: {
          sponsored_post: {
            brand: deal.brand,
            url: post.url,
            title: post.title,
            platform: post.platform,
            date: post.date,
            disclosure: post.disclosure,
            audience: post.creator.audience,
          },
        },
      });
      if (savedCreatorPost.err) {
        saveErrors.push(savedCreatorPost.val.message);
      }
    }

    if (deal.contact.profileUrl === null) {
      continue;
    }
    const saved = await DB_UTILS.savePersonInfo({
      profileUrl: deal.contact.profileUrl,
      name: deal.contact.name,
      info: {
        brand_deal: contactInfo(deal, creator?.profileUrl ?? null),
        ...linkedInFields(deal),
      },
    });
    if (saved.err) {
      saveErrors.push(saved.val.message);
    }
  }
  return saveErrors;
}

// Brand research already found the contact on LinkedIn, so fill what
// the avatar lookup (src/features/paths/linkedin-photos.ts) would ask
// Autumn for, and mark it done so it doesn't start a second task.
function linkedInFields(deal: BrandDeal): Record<string, unknown> {
  const url = deal.contact.profileUrl;
  if (url === null || !/linkedin\.com\/in\//i.test(url) || deal.contact.name === null) {
    return {};
  }
  const now = new Date().toISOString();
  const fields: Record<string, unknown> = {
    linkedin_url: url.toLowerCase(),
    linkedin_name: deal.contact.name,
    linkedin_lookup_at: now,
    linkedin_name_checked_at: now,
  };
  const photo = deal.contact.photoUrl;
  if (photo && /^https:\/\//.test(photo)) {
    fields.autumn_photo_url = photo;
  }
  return fields;
}

function contactInfo(deal: BrandDeal, creatorUrl: string | null) {
  return {
    brand: deal.brand,
    brandUrl: deal.brandUrl,
    role: deal.contact.role,
    creatorProgramUrl: deal.creatorProgramUrl,
    foundFor: creatorUrl,
  };
}
