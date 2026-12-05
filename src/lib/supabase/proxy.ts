import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { getDevLogin } from "@/lib/server-env";

const PUBLIC_PATHS = ["/login", "/auth"];

function isPublicPath(pathname: string) {
  for (const path of PUBLIC_PATHS) {
    if (pathname.startsWith(path)) {
      return true;
    }
  }
  return false;
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const cookie of cookiesToSet) {
            request.cookies.set(cookie.name, cookie.value);
          }
          response = NextResponse.next({ request });
          for (const cookie of cookiesToSet) {
            response.cookies.set(cookie.name, cookie.value, cookie.options);
          }
          // Stops CDNs from caching a response that carries a session.
          for (const [key, value] of Object.entries(headers)) {
            response.headers.set(key, value);
          }
        },
      },
    },
  );

  // Refreshes the session. Keep this right after creating the client.
  const { data } = await supabase.auth.getClaims();
  let isSignedIn = Boolean(data?.claims);
  const isPublic = isPublicPath(request.nextUrl.pathname);

  // Dev and preview only: sign in as the shared team account. Skipped on
  // /login so signing out still lets you try another account.
  const devLogin = getDevLogin();
  if (!isSignedIn && !isPublic && devLogin !== null) {
    const { error } = await supabase.auth.signInWithPassword(devLogin);
    isSignedIn = error === null;
  }

  if (!isSignedIn && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    const redirect = NextResponse.redirect(loginUrl);
    for (const cookie of response.cookies.getAll()) {
      redirect.cookies.set(cookie);
    }
    return redirect;
  }

  return response;
}
