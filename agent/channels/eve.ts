import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import { type AuthFn, localDev, vercelOidc } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";
import { profileFromMetadata, requesterFor } from "@/features/auth/profile";

// The browser calls /eve/v1/* on our own domain, so the Supabase session
// cookie comes along. Signed-in Warm Path users may talk to the agent.
const supabaseSession: AuthFn<Request> = async (request) => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const cookieHeader = request.headers.get("cookie");
  if (!url || !key || !cookieHeader) {
    return null;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        const cookies = [];
        for (const cookie of parseCookieHeader(cookieHeader)) {
          cookies.push({ name: cookie.name, value: cookie.value ?? "" });
        }
        return cookies;
      },
      // The Next.js proxy refreshes the session; nothing to write here.
      setAll() {},
    },
  });

  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) {
    return null;
  }
  // The header's "Mock data" toggle (src/features/paths/data-mode.ts):
  // tools read it from ctx.session.auth (agent/lib/data-mode.ts).
  const mock = parseCookieHeader(cookieHeader).some(
    (cookie) => cookie.name === "warmpath-data" && cookie.value === "mock",
  );
  const attributes: Record<string, string> = {};
  if (mock) attributes.dataMode = "mock";
  // Who the user is in the graph, from their /profile links. Tools start
  // routes and research from here (agent/lib/me.ts).
  // Read the profile from Supabase, not the token: the token keeps the
  // metadata it was issued with, so links saved since then wouldn't show.
  const { data: fresh } = await supabase.auth.getUser();
  const user = fresh.user;
  const profile = profileFromMetadata(user?.user_metadata ?? data.claims.user_metadata);
  const profileUrl = requesterFor(user?.email ?? (data.claims.email as string | undefined), profile);
  if (profileUrl) attributes.profileUrl = profileUrl;
  if (profile?.name) attributes.name = profile.name;
  return {
    authenticator: "supabase",
    principalId: userId,
    principalType: "user",
    attributes,
  };
};

export default eveChannel({
  auth: [
    supabaseSession,
    // The eve TUI and our own server code on Vercel.
    vercelOidc(),
    // Open on localhost for `eve dev`; ignored in production.
    localDev(),
  ],
});
