import { z } from "zod";
import { coachFeedback } from "@/features/practice/coach";
import { fail, readJson, signedIn } from "@/features/practice/http";
import { PLAZA } from "@/lib/flags";
import { personaSchema, practiceContextSchema, turnSchema } from "@/features/practice/types";

const bodySchema = z.object({
  context: practiceContextSchema,
  persona: personaSchema,
  turns: z.array(turnSchema).max(40),
});

export async function POST(request: Request) {
  if (!PLAZA) return fail(404, "Not found.");
  if (!(await signedIn())) return fail(401, "Sign in first.");
  const body = await readJson(request, bodySchema);
  if (!body) return fail(400, "Bad practice transcript.");
  const feedback = await coachFeedback(body.context, body.persona, body.turns);
  if (feedback.err) {
    console.error("[practice] feedback failed:", feedback.val.message);
    return fail(502, "Couldn't score this one. Try again.");
  }
  return Response.json({ feedback: feedback.val });
}
