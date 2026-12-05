import { z } from "zod";
import { fail, readJson, signedIn } from "@/features/practice/http";
import { PLAZA } from "@/lib/flags";
import { speak } from "@/features/practice/speech";
import { isVoiceKey } from "@/features/practice/voices";

const bodySchema = z.object({
  text: z.string().min(1).max(600),
  voice: z.string().refine(isVoiceKey),
});

// One chunk (a sentence or two) of the persona's line as mp3. The room asks
// for the next chunk while the current one plays, so speech never waits.
export async function POST(request: Request) {
  if (!PLAZA) return fail(404, "Not found.");
  if (!(await signedIn())) return fail(401, "Sign in first.");
  const body = await readJson(request, bodySchema);
  if (!body || !isVoiceKey(body.voice)) return fail(400, "Bad speech request.");

  const audio = await speak(body.text, body.voice, request.signal);
  if (audio.err) {
    console.error("[voice] speak failed:", audio.val.message);
    return fail(502, audio.val.message);
  }
  return new Response(new Uint8Array(audio.val), {
    headers: { "content-type": "audio/mpeg", "cache-control": "no-store" },
  });
}
