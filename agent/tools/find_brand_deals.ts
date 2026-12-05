import { defineWorkflowTool } from "eve/tools";
import { z } from "zod";
import type { AutumnRow } from "@/features/autumn/types";
import { runAutumnTask } from "../lib/autumn-run";
import { resolvePerson, cellText, type ResolvedPerson } from "../lib/resolve-person";
import { personInputSchema } from "../lib/schemas";

// Finds brands that pay creators like this one, and the person at each
// brand who runs creator partnerships. A brand deal starts with a warm
// intro to that person, so the next step is get_warm_lead to them.

const COLUMNS = {
  brand_name: { type: "str", description: "Brand name." },
  brand_url: { type: "url", description: "Brand website." },
  sponsorship_evidence: {
    type: "str",
    description:
      "One sentence naming a specific recent paid partnership or sponsored post between this brand and a creator in the same niche: who, what, when.",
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

const COLUMN_NAMES = Object.keys(COLUMNS);

export default defineWorkflowTool({
  description:
    "Find brand deals for a creator: brands that recently paid creators in the same niche, proof of each sponsorship, the brand's creator program, and the person who runs creator partnerships there. Saves the contacts. Takes several minutes and costs Autumn credits. Afterwards, offer get_warm_lead from the creator to the contact of the brand they pick.",
  inputSchema: z.object({
    creator: personInputSchema.describe("The creator looking for brand deals."),
    niche: z
      .string()
      .describe("What the creator makes, in their words: 'running and marathon training'."),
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
        prompt: buildPrompt(resolved, niche, audience ?? null, maxBrands),
        schema: COLUMNS,
        schemaOrder: COLUMN_NAMES,
        targetCount: maxBrands,
      },
      ctx.abortSignal,
    );

    const saved = await saveBrands(resolved, niche, run.rows);
    return {
      creator: resolved,
      niche,
      autumnTaskId: run.taskId,
      creditsUsed: run.creditsUsed,
      ...saved,
    };
  },
});

function buildPrompt(
  creator: ResolvedPerson,
  niche: string,
  audience: string | null,
  maxBrands: number,
) {
  const who = creator.name ? `${creator.name} (${creator.profileUrl})` : creator.profileUrl;
  const lines = [
    `The creator is ${who}. They make ${niche} content.`,
  ];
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

async function saveBrands(creator: ResolvedPerson, niche: string, rows: AutumnRow[]) {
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
      sponsorshipSource: row.sources.sponsorship_evidence ?? null,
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
