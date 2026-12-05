import { fail, signedIn } from "@/features/practice/http";
import { PLAZA } from "@/lib/flags";
import { transcribe } from "@/features/practice/speech";

const MAX_BYTES = 8 * 1024 * 1024;

// Takes one recorded clip from the mic and returns what was said.
export async function POST(request: Request) {
  if (!PLAZA) return fail(404, "Not found.");
  if (!(await signedIn())) return fail(401, "Sign in first.");
  const form = await request.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0 || audio.size > MAX_BYTES) {
    return fail(400, "Send one audio clip under 8 MB.");
  }
  const text = await transcribe(new Uint8Array(await audio.arrayBuffer()));
  if (text.err) {
    console.error("[voice] listen failed:", text.val.message);
    return fail(502, text.val.message);
  }
  return Response.json({ text: text.val });
}
