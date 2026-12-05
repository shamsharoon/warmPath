import { z } from "zod";

// A person as the model names them in plain language. A profile URL is
// best; a name alone works and is looked up (see resolve-person.ts).
export const personInputSchema = z.object({
  name: z.string().optional().describe("Full name, as the user said it."),
  profileUrl: z
    .url()
    .optional()
    .describe("Public profile URL (GitHub, LinkedIn, personal site), if known."),
  hint: z
    .string()
    .optional()
    .describe("Anything that tells same-named people apart: school, company, city."),
});
