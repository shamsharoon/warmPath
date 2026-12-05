import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import {
  BRAND_DEAL_COLUMN_NAMES,
  BRAND_DEAL_COLUMNS,
  buildBrandDealPrompt,
} from "@/features/autumn/brand-deals-brief";
import type { AutumnRow } from "@/features/autumn/types";
import { runAutumnTask } from "../lib/autumn-run";
import { resolvePerson, cellText, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

// Finds brands that pay creators like this one, and the person at each
// brand who runs creator partnerships. A brand deal starts with a warm
// intro to that person, so the next step is get_warm_lead to them.

export default defineWorkflowTool({
  description:
    "Find brand deals for a creator: brands that recently paid creators in the same niche, proof of each sponsorship, the brand's creator program, and the person who runs creator partnerships there. Saves the contacts. Takes several minutes and costs Autumn credits. Afterwards, offer get_warm_lead from the creator to the contact of the brand they pick.",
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
  }),
  async task({ creator, niche, audience, maxBrands }, ctx) {
    "use workflow";
    const resolved = await resolvePerson(creator, ctx.abortSignal);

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

    const foundNiche = run.rows.length > 0 ? cellText(run.rows[0], "creator_niche") : null;
    const usedNiche = niche ?? foundNiche;
    const saved = await saveBrands(resolved, usedNiche, run.rows);
    return {
      creator: resolved,
      niche: usedNiche,
      autumnTaskId: run.taskId,
      creditsUsed: run.creditsUsed,
      ...saved,
    };
  },
});

async function saveBrands(creator: ResolvedPerson, niche: string | null, rows: AutumnRow[]) {
  "use step";
  const { DB_UTILS } = await import("@/features/research/db/dbUtils");

  const brands = [];
  const saveErrors: string[] = [];
  for (const row of rows) {
    const contactUrl = cellText(row, "contact_profile_url")?.trim().toLowerCase() ?? null;
    const brand = {
      brand: cellText(row, "brand_name"),
      brandUrl: cellText(row, "brand_url"),
      sponsorshipEvidence: cellText(row, "sponsorship_evidence"),
      sponsorshipSource:
        cellText(row, "sponsorship_url") ?? row.sources.sponsorship_evidence ?? null,
      sponsoredCreator: cellText(row, "sponsored_creator"),
      creatorProgramUrl: cellText(row, "creator_program_url"),
      fitReason: cellText(row, "fit_reason"),
      contact: {
        name: cellText(row, "contact_name"),
        profileUrl: contactUrl,
        role: cellText(row, "contact_role"),
        source: row.sources.contact_name ?? null,
      },
    };
    brands.push(brand);

    // Without a profile URL we can't save the contact or route to them.
    // The brand is still worth showing: the program page is a cold way in.
    if (contactUrl === null) {
      continue;
    }
    const saved = await DB_UTILS.savePersonInfo({
      profileUrl: contactUrl,
      name: brand.contact.name,
      info: {
        brand_deal: {
          brand: brand.brand,
          brandUrl: brand.brandUrl,
          role: brand.contact.role,
          creatorProgramUrl: brand.creatorProgramUrl,
          sponsorshipEvidence: brand.sponsorshipEvidence,
          sponsorshipSource: brand.sponsorshipSource,
          foundFor: { creator: creator.profileUrl, niche },
        },
      },
    });
    if (saved.err) {
      saveErrors.push(saved.val.message);
    }
  }

  return { brands, saveErrors };
}
