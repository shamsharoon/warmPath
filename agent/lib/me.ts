import type { ResolvedPerson } from "./resolve-person";

// The signed-in Warm Path user, as the channel authenticated them
// (agent/channels/eve.ts). Null for callers that aren't a Supabase user,
// such as the local `eve dev` terminal.
export function signedInUserId(session: {
  auth: { current?: { authenticator?: string; principalId?: string } | null };
}): string | null {
  const current = session.auth.current;
  if (!current || current.authenticator !== "supabase" || !current.principalId) {
    return null;
  }
  return current.principalId;
}

// Who "me" is in public. Null until the user has told Path their name
// (set_my_profile). Call from a workflow body.
export async function loadMe(userId: string): Promise<ResolvedPerson | null> {
  "use step";
  const { getMyProfile } = await import("@/features/auth/my-profile");
  const found = await getMyProfile(userId);
  if (found.err) {
    throw new Error(found.val.message);
  }
  return found.val;
}
