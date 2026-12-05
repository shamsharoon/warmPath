import { defineWorkflowTool } from "eve/tools";
import { resolvePerson, type ResolvedPerson } from "../lib/resolve-person";
import { signedInUserId } from "../lib/me";
import { personInputSchema } from "../lib/schemas";

// Remembers who the signed-in user is in public, so tools that act for
// "me" (find_brand_deals) don't have to ask again.
export default defineWorkflowTool({
  description:
    "Remember who the signed-in user is: their name, and a profile link only if they typed one. Call this the first time a tool says it doesn't know who the user is, or when the user says who they are. Finds their public profile (free if saved, otherwise a few credits).",
  inputSchema: personInputSchema,
  async task(person, ctx) {
    "use workflow";
    const userId = signedInUserId(ctx.session);
    if (userId === null) {
      throw new Error("Only a signed-in Warm Path user can be remembered.");
    }
    const me = await resolvePerson(person, ctx.abortSignal);
    return { me: await saveMe(userId, me) };
  },
});

async function saveMe(userId: string, me: ResolvedPerson) {
  "use step";
  const { saveMyProfile } = await import("@/features/auth/my-profile");
  const saved = await saveMyProfile(userId, me);
  if (saved.err) {
    throw new Error(saved.val.message);
  }
  return saved.val;
}
