import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { env } from "@/lib/env";

// `readOnly` never writes the session cookies. Use it for code that only
// needs to know who's signed in, like server actions the page calls in the
// background: a cookie write there forces the page to refresh (Safari falls
// back to a full reload), and two at once can garble the cookie. The proxy
// already refreshes the session on every request.
export async function createClient({ readOnly = false }: { readOnly?: boolean } = {}) {
  // Supabase reads the clock to check session expiry. Cache Components
  // needs this marker first; it resolves at once outside prerendering.
  await io();
  const cookieStore = await cookies();

  return createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          if (readOnly) return;
          // Server Components can't write cookies. The proxy refreshes the
          // session on every request, so skipping the write here is safe.
          try {
            for (const cookie of cookiesToSet) {
              cookieStore.set(cookie.name, cookie.value, cookie.options);
            }
          } catch {}
        },
      },
    },
  );
}
