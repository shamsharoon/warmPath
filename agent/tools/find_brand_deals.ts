import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import {
  BRAND_DEAL_COLUMN_NAMES,
  BRAND_DEAL_COLUMNS,
  brandDealsFromRawRows,
  buildBrandDealPrompt,
  POSTS_PER_BRAND,
  upgradeSavedDeals,
  type BrandDeal,
  type SavedBrandDeals,
} from "@/features/autumn/brand-deals-brief";
import { runAutumnTask } from "../lib/autumn-run";
import { meOrSignedIn, signedInUserId } from "../lib/me";
import { resolvePerson, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

// Finds brands that pay creators like the user, with real sponsored posts
// and the creators who made them. Those creators are the warm way in: one
// who already got paid can introduce the user or name the right person,
// so the next step is get_warm_lead to a creator.
// Saved deals are reused, so asking again costs nothing.

export default defineWorkflowTool({
  description:
    "Find brand deals for the signed-in user, who is the creator: brands that recently paid creators in the same niche, with up to three real sponsored posts each and the creators who made them, plus the brand's creator program and partnerships contact. Uses the deals saved on this login when there are some (free). Otherwise researches with Autumn (several minutes, about 120 credits) and saves them. Afterwards, offer get_warm_lead from the user to one of the paid creators: a creator who worked with the brand is a warmer way in than a cold message to the brand.",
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
    refresh: z
      .boolean()
      .default(false)
      .describe("Research again even if saved deals exist. Costs credits."),
  }),
  async task({ me, niche, audience, maxBrands, refresh }, ctx) {
    "use workflow";
    const userId = signedInUserId(ctx.session);
    if (userId === null) {
      throw new Error("Brand deals are for the signed-in user. Sign in to Warm Path first.");
    }

    if (!refresh) {
      const saved = await loadSaved(userId);
      if (saved !== null) {
        return { fromSaved: true, ...upgradeSavedDeals(saved) };
      }
    }

    // Who the user is comes from their /profile, like route search.
    const resolved = await resolvePerson(meOrSignedIn(ctx, me), ctx.abortSignal);

    const run = await runAutumnTask(
      {
        prompt: buildBrandDealPrompt({
          creator: { ...resolved, hint: me?.hint ?? null },
          niche: niche ?? null,
          audience: audience ?? null,
          maxBrands,
        }),
        schema: BRAND_DEAL_COLUMNS,
        schemaOrder: BRAND_DEAL_COLUMN_NAMES,
        targetCount: maxBrands * POSTS_PER_BRAND,
      },
      ctx.abortSignal,
    );

    const found = brandDealsFromRawRows(run.rows.map((row) => row.raw));
    const deals: SavedBrandDeals = {
      niche: niche ?? found.niche,
      autumnTaskId: run.taskId,
      brands: await withYouTubeDetails(found.brands),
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

async function withYouTubeDetails(brands: BrandDeal[]) {
  "use step";
  const { addYouTubeDetails } = await import("@/features/autumn/youtube-videos");
  return addYouTubeDetails(brands);
}

async function loadSaved(userId: string): Promise<SavedBrandDeals | null> {
  "use step";
  const { getUserBrandDeals } = await import("@/features/auth/user-brand-deals");
  const found = await getUserBrandDeals(userId);
  return found.ok ? found.val : null;
}

// The full list goes on the signed-in login. Each paid creator and brand
// contact is saved as a person so get_warm_lead can route to them.
async function saveDeals(userId: string, creator: ResolvedPerson, deals: SavedBrandDeals) {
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
