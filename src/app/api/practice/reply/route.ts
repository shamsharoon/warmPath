import { canUseAiGateway } from "@/lib/server-env";
import { z } from "zod";
import { guidedReply, streamPersonaReply } from "@/features/practice/coach";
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
  const { context, persona, turns } = body;
  const headers = { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" };
  if (!canUseAiGateway()) return new Response(guidedReply(context, turns), { headers });
  const reader = streamPersonaReply(context, persona, turns, request.signal).textStream.getReader();
  const encoder = new TextEncoder();
  let emitted = false;
  const responseBody = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const chunk = await reader.read();
        if (!chunk.done) {
          emitted ||= Boolean(chunk.value.trim());
          controller.enqueue(encoder.encode(chunk.value));
          return;
        }
      } catch (error) {
        if (!request.signal.aborted) console.error("[practice] live reply unavailable", error);
      }
      if (!emitted && !request.signal.aborted) controller.enqueue(encoder.encode(guidedReply(context, turns)));
      controller.close();
    },
    cancel(reason) { return reader.cancel(reason); },
  });
  return new Response(responseBody, { headers });
}
