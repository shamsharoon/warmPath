import { z } from "zod";
import { streamPersonaReply } from "@/features/practice/coach";
import { fail, readJson, signedIn } from "@/features/practice/http";
import { PLAZA } from "@/lib/flags";
import { personaSchema, practiceContextSchema, turnSchema } from "@/features/practice/types";

const bodySchema = z.object({
  context: practiceContextSchema,
  persona: personaSchema,
  turns: z.array(turnSchema).min(1).max(40),
});

// Streams the persona's next line as plain text. The first bracketed word is
// the mood for the buddy's face; a trailing [agrees] ends the rehearsal.
export async function POST(request: Request) {
  if (!PLAZA) return fail(404, "Not found.");
  if (!(await signedIn())) return fail(401, "Sign in first.");
  const body = await readJson(request, bodySchema);
  if (!body) return fail(400, "Bad practice turn.");
  return streamPersonaReply(body.context, body.persona, body.turns).toTextStreamResponse();
}
