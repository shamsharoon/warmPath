import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import {
  BRAND_DEAL_COLUMN_NAMES,
  BRAND_DEAL_COLUMNS,
  brandDealsFromRawRows,
  buildBrandDealPrompt,
  buildNamedBrandPrompt,
  buildNetworkBrandPrompt,
  NETWORK_POSTS_PER_BRAND,
  POSTS_PER_BRAND,
  upgradeSavedDeals,
  type BrandDeal,
  type SavedBrandDeals,
} from "@/features/autumn/brand-deals-brief";
import { runAutumnTask } from "../lib/autumn-run";
import { meOrSignedIn, signedInUser, signedInUserId } from "../lib/me";
import { resolvePerson, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

// Finds brand deals the user can actually get into. The brands come from
// their network: the companies people they know work or worked at.
// Research checks which of those pay creators, with real sponsored posts,
// the creator program and the partnerships contact. The stage then shows
// the person the user knows there first. With no network yet, it falls
// back to brands that sponsor the user's niche.
// Saved deals are reused, so asking again costs nothing.

const MAX_NETWORK_BRANDS = 8;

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
    refresh: z
      .boolean()
      .default(false)
      .describe("Research again even if saved deals exist. Costs credits."),
  }),
  async task({ me, niche, audience, maxBrands, brands, refresh }, ctx) {
    "use workflow";
    const userId = signedInUserId(ctx.session);
    if (userId === null) {
      throw new Error("Brand deals are for the signed-in user. Sign in to Warm Path first.");
    }

    const named = brands ?? [];
    if (named.length > 0) {
      return findNamedBrands(userId, named, refresh, me, ctx);
    }

    const saved = await loadSaved(userId);
    if (!refresh) {
      // Saves from before brands came from the network (no source) are
      // researched again.
      if (saved !== null && saved.source !== undefined) {
        return { fromSaved: true, ...upgradeSavedDeals(saved) };
      }
    }

    // Who the user is comes from their /profile, like route search.
    const resolved = await resolvePerson(meOrSignedIn(ctx, me), ctx.abortSignal);
    const requesterUrl = signedInUser(ctx)?.profileUrl ?? resolved.profileUrl;
    const companies = await pickNetworkBrands(requesterUrl);

    const fromNetwork = companies.length > 0;
    const prompt = fromNetwork
      ? buildNetworkBrandPrompt({ creator: resolved, companies })
      : buildBrandDealPrompt({
          creator: { ...resolved, hint: me?.hint ?? null },
          niche: niche ?? null,
          audience: audience ?? null,
          maxBrands,
        });
    const run = await runAutumnTask(
      {
        prompt,
        schema: BRAND_DEAL_COLUMNS,
        schemaOrder: BRAND_DEAL_COLUMN_NAMES,
        targetCount: fromNetwork
          ? companies.length * NETWORK_POSTS_PER_BRAND
          : maxBrands * POSTS_PER_BRAND,
      },
      ctx.abortSignal,
    );

    const found = brandDealsFromRawRows(run.rows.map((row) => row.raw));
    const foundBrands = await withYouTubeDetails(found.brands);
    const deals: SavedBrandDeals = {
      source: fromNetwork ? "network" : "niche",
      niche: niche ?? found.niche,
      autumnTaskId: run.taskId,
      brands: mergeBrands(saved === null ? [] : upgradeSavedDeals(saved).brands, foundBrands),
    };
    const saveErrors = await saveDeals(userId, resolved, deals);
    return {
      creator: resolved,
      fromSaved: false,
      creditsUsed: run.creditsUsed,
      ...deals,
      saveErrors,
    };
  },
});

type TaskContext = Parameters<typeof meOrSignedIn>[0] & { abortSignal: AbortSignal };

// Brands the user named in chat. Saved brands with those names answer for
// free. The rest are researched and added to the saved list, so the
// brand deals page keeps them too.
async function findNamedBrands(
  userId: string,
  named: string[],
  refresh: boolean,
  me: z.infer<typeof personInputSchema> | undefined,
  ctx: TaskContext,
) {
  const saved = await loadSaved(userId);
  const savedBrands = saved === null ? [] : upgradeSavedDeals(saved).brands;

  let missing = named;
  if (!refresh) {
    missing = [];
    for (const name of named) {
      if (!hasBrand(savedBrands, name)) {
        missing.push(name);
      }
    }
  }
  if (missing.length === 0 && saved !== null) {
    return {
      fromSaved: true,
      ...upgradeSavedDeals(saved),
      brands: pickBrands(savedBrands, named),
    };
  }

  const resolved = await resolvePerson(meOrSignedIn(ctx, me), ctx.abortSignal);
  const run = await runAutumnTask(
    {
      prompt: buildNamedBrandPrompt({ creator: resolved, brands: missing }),
      schema: BRAND_DEAL_COLUMNS,
      schemaOrder: BRAND_DEAL_COLUMN_NAMES,
      targetCount: missing.length * POSTS_PER_BRAND,
    },
    ctx.abortSignal,
  );
  const found = brandDealsFromRawRows(run.rows.map((row) => row.raw));
  const foundBrands = await withYouTubeDetails(found.brands);

  // Merge into the saved list: new research replaces a saved brand with
  // the same name. A first save has no source, so "find brand deals for
  // me" still researches the user's network later and keeps these.
  const merged = mergeBrands(savedBrands, foundBrands);
  const deals: SavedBrandDeals = {
    source: saved?.source,
    niche: saved?.niche ?? found.niche,
    autumnTaskId: run.taskId,
    brands: merged,
  };
  const saveErrors = await saveDeals(userId, resolved, deals);
  return {
    creator: resolved,
    fromSaved: false,
    creditsUsed: run.creditsUsed,
    ...deals,
    brands: pickBrands(merged, named),
    saveErrors,
  };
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
  creator: ResolvedPerson,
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
      info: { brand_deal: contactInfo(deal, creator.profileUrl) },
    });
    if (saved.err) {
      saveErrors.push(saved.val.message);
    }
  }
  return saveErrors;
}

function contactInfo(deal: BrandDeal, creatorUrl: string) {
  return {
    brand: deal.brand,
    brandUrl: deal.brandUrl,
    role: deal.contact.role,
    creatorProgramUrl: deal.creatorProgramUrl,
    foundFor: creatorUrl,
  };
}
