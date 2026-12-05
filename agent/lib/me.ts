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
