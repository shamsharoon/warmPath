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
import { loadMe, signedInUserId } from "../lib/me";
import type { ResolvedPerson } from "../lib/resolve-person";

// Finds brands that pay creators like the user, with real sponsored posts
// and the creators who made them. Those creators are the warm way in: one
// who already got paid can introduce the user or name the right person,
// so the next step is get_warm_lead to a creator.
// Saved deals are reused, so asking again costs nothing.

export default defineWorkflowTool({
  description:
    "Find brand deals for the signed-in user, who is the creator: brands that recently paid creators in the same niche, with up to three real sponsored posts each and the creators who made them, plus the brand's creator program and partnerships contact. Uses saved deals when we have them (free). Otherwise researches with Autumn (several minutes, about 120 credits) and saves them. Afterwards, offer get_warm_lead from the user to one of the paid creators: a creator who worked with the brand is a warmer way in than a cold message to the brand. If it says it doesn't know who the user is, ask their full name, call set_my_profile, then call this again.",
  inputSchema: z.object({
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
  async task({ niche, audience, maxBrands, refresh }, ctx) {
    "use workflow";
    const userId = signedInUserId(ctx.session);
    if (userId === null) {
      throw new Error("Brand deals are for the signed-in user. Sign in to Warm Path first.");
    }
    const resolved = await loadMe(userId);
    if (resolved === null) {
      throw new Error(
        "I don't know who the user is yet. Ask for their full name, call set_my_profile, then try again.",
      );
    }

    if (!refresh) {
      const saved = await loadSaved(resolved.profileUrl);
      if (saved !== null) {
        return { creator: resolved, fromSaved: true, ...upgradeSavedDeals(saved) };
      }
    }

    const run = await runAutumnTask(
      {
        prompt: buildBrandDealPrompt({
          creator: { ...resolved, hint: null },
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
      brands: found.brands,
    };
    const saveErrors = await saveDeals(resolved, deals);
    return {
      creator: resolved,
      fromSaved: false,
      creditsUsed: run.creditsUsed,
      ...deals,
      saveErrors,
    };
  },
});

async function loadSaved(creatorUrl: string): Promise<SavedBrandDeals | null> {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");
  const person = await DB_UTILS.getSavedPerson(creatorUrl);
  if (person.err || person.val === null) {
    return null;
  }
  const deals = person.val.info?.brand_deals as SavedBrandDeals | undefined;
  if (!deals || deals.brands.length === 0) {
    return null;
  }
  return deals;
}

// The full list goes on the user. Each paid creator and brand contact is
// saved as a person so get_warm_lead can route to them.
async function saveDeals(creator: ResolvedPerson, deals: SavedBrandDeals) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");
  const saveErrors: string[] = [];

  const savedCreator = await DB_UTILS.savePersonInfo({
    profileUrl: creator.profileUrl,
    name: creator.name,
    info: { brand_deals: deals },
  });
  if (savedCreator.err) {
    saveErrors.push(savedCreator.val.message);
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
