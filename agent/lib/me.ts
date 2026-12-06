import type { PersonInput } from "./resolve-person";

// The signed-in user, as agent/channels/eve.ts passes them in: their main
// profile URL and name from /profile. Null for the TUI or signed-out calls.
type WithAuth = {
  session: { auth: { current?: { attributes?: Record<string, unknown> } | null } };
};

export function signedInUser(ctx: WithAuth): { name?: string; profileUrl: string } | null {
  const attributes = ctx.session.auth.current?.attributes;
  const profileUrl = attributes?.profileUrl;
  if (typeof profileUrl !== "string" || !profileUrl) return null;
  const name = typeof attributes?.name === "string" ? attributes.name : undefined;
  return { name, profileUrl };
}

// The person the model named as the user, or the signed-in user when it
// left them out. The signed-in profile wins: it's who the user really is.
export function meOrSignedIn(ctx: WithAuth, given: PersonInput | undefined): PersonInput {
  const signedIn = signedInUser(ctx);
  if (signedIn) {
    return { ...given, profileUrl: signedIn.profileUrl, name: signedIn.name ?? given?.name };
  }
  if (given) return given;
  throw new Error("Ask the user for their full name, or to add their GitHub or LinkedIn on their profile.");
}

// The signed-in Supabase login's id, where brand deals are saved. Null for
// callers that aren't a Supabase user, such as the local `eve dev` terminal.
export function signedInUserId(session: {
  auth: { current?: { authenticator?: string; principalId?: string } | null };
}): string | null {
  const current = session.auth.current;
  if (!current || current.authenticator !== "supabase" || !current.principalId) {
    return null;
  }
  return current.principalId;
}
