import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import {
  BRAND_DEAL_COLUMN_NAMES,
  BRAND_DEAL_COLUMNS,
  brandDealsFromRawRows,
  buildBrandDealPrompt,
  type BrandDeal,
  type SavedBrandDeals,
} from "@/features/autumn/brand-deals-brief";
import { runAutumnTask } from "../lib/autumn-run";
import { resolvePerson, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

// Finds brands that pay creators like this one, and the person at each
// brand who runs creator partnerships. A brand deal starts with a warm
// intro to that person, so the next step is get_warm_lead to them.
// Saved deals are reused, so asking again costs nothing.

export default defineWorkflowTool({
  description:
    "Find brand deals for a creator: brands that recently paid creators in the same niche, proof of each sponsorship, the brand's creator program, and the person who runs creator partnerships there. Uses saved deals when we have them (free). Otherwise researches with Autumn (several minutes, about 90 credits) and saves them. Afterwards, offer get_warm_lead from the creator to the contact of the brand they pick.",
  inputSchema: z.object({
    creator: personInputSchema.describe("The creator looking for brand deals."),
    niche: z
      .string()
      .optional()
      .describe(
        "What the creator makes, in their words: 'running and marathon training'. Leave out if unknown: the research works it out.",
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
      .default(5)
      .describe("How many brands to look for."),
    refresh: z
      .boolean()
      .default(false)
      .describe("Research again even if saved deals exist. Costs credits."),
  }),
  async task({ creator, niche, audience, maxBrands, refresh }, ctx) {
    "use workflow";
    const resolved = await resolvePerson(creator, ctx.abortSignal);

    if (!refresh) {
      const saved = await loadSaved(resolved.profileUrl);
      if (saved !== null) {
        return { creator: resolved, fromSaved: true, ...saved };
      }
    }

    const run = await runAutumnTask(
      {
        prompt: buildBrandDealPrompt({
          creator: { ...resolved, hint: creator.hint ?? null },
          niche: niche ?? null,
          audience: audience ?? null,
          maxBrands,
        }),
        schema: BRAND_DEAL_COLUMNS,
        schemaOrder: BRAND_DEAL_COLUMN_NAMES,
        targetCount: maxBrands,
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

// The full list goes on the creator; each contact is saved as a person so
// get_warm_lead can route to them.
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
    sponsorshipEvidence: deal.sponsorshipEvidence,
    sponsorshipUrl: deal.sponsorshipUrl,
    foundFor: creatorUrl,
  };
}
