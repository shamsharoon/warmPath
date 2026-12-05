import { createServerClient, parseCookieHeader } from "@supabase/ssr";
import { type AuthFn, localDev, vercelOidc } from "eve/channels/auth";
import { eveChannel } from "eve/channels/eve";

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
  return {
    authenticator: "supabase",
    principalId: userId,
    principalType: "user",
    attributes: mock ? { dataMode: "mock" } : ({} as Record<string, string>),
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
