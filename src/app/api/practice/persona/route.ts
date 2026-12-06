import { canUseAiGateway } from "@/lib/server-env";
import { buildPersona, fallbackPersona } from "@/features/practice/coach";
import { fail, readJson, signedIn } from "@/features/practice/http";
import { PLAZA } from "@/lib/flags";
import { practiceContextSchema } from "@/features/practice/types";

export async function POST(request: Request) {
  if (!PLAZA) return fail(404, "Not found.");
  if (!(await signedIn())) return fail(401, "Sign in first.");
  const context = await readJson(request, practiceContextSchema);
  if (!context) return fail(400, "Bad practice context.");

  if (!canUseAiGateway()) return Response.json({ persona: fallbackPersona(context), fallback: true });
  const persona = await buildPersona(context);
  if (persona.err) {
    console.error("[practice] persona fell back:", persona.val.message);
    return Response.json({ persona: fallbackPersona(context), fallback: true });
  }
  return Response.json({ persona: persona.val, fallback: false });
}
