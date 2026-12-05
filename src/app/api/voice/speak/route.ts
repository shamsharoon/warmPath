import { z } from "zod";
import { speak } from "@/features/practice/eleven";
import { fail, readJson, signedIn } from "@/features/practice/http";
import { voiceIdFor } from "@/features/practice/voices";

const bodySchema = z.object({
  text: z.string().min(1).max(600),
  voice: z.string(),
});

export async function POST(request: Request) {
  if (!(await signedIn())) return fail(401, "Sign in first.");
  const body = await readJson(request, bodySchema);
  const voiceId = body ? voiceIdFor(body.voice) : null;
  if (!body || !voiceId) return fail(400, "Bad speech request.");

  const audio = await speak(body.text, voiceId);
  if (audio.err) {
    console.error("[voice] speak failed:", audio.val.message);
    return fail(502, audio.val.message);
  }
  return new Response(audio.val, {
    headers: { "content-type": "audio/mpeg", "cache-control": "no-store" },
  });
}
