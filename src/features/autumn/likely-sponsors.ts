import { generateText, Output } from "ai";
import { z } from "zod";
import { MODEL } from "@/features/ai/model";

// A cheap first pass before paid research: which of these employers
// plausibly pay creators or influencers (consumer brands, software tools,
// banks and fintech with creator campaigns), so research credits go only
// on those. A utility, a law firm or a two-person startup is dropped.

const pickSchema = z.object({
  likely: z
    .array(z.string())
    .describe("Company names, copied exactly from the list, most likely sponsor first."),
});

export async function likelySponsors(companies: string[], max: number): Promise<string[]> {
  if (companies.length <= max) return companies;
  try {
    const { output } = await generateText({
      model: MODEL,
      output: Output.object({ schema: pickSchema }),
      prompt: [
        "Which of these companies have plausibly paid YouTube, TikTok, Instagram or newsletter creators for sponsored content or run a creator, ambassador or affiliate program?",
        `Pick at most ${max}, most likely first. Copy names exactly.`,
        "",
        ...companies.map((company) => `- ${company}`),
      ].join("\n"),
    });
    const known = new Set(companies);
    const picked = output.likely.filter((name) => known.has(name)).slice(0, max);
    return picked.length > 0 ? picked : companies.slice(0, max);
  } catch {
    // The first pass is only a saving; without it, keep the network order.
    return companies.slice(0, max);
  }
}
