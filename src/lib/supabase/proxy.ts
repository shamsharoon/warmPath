import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { DEV_LOGIN_OFF_COOKIE, isDevLoginOn, signInAsDev } from "./dev-login";

const PUBLIC_PATHS = ["/login", "/auth"];

function isPublicPath(pathname: string) {
  for (const path of PUBLIC_PATHS) {
    if (pathname.startsWith(path)) {
      return true;
    }
  }
  return false;
}

function redirectKeepingCookies(
  request: NextRequest,
  pathname: string,
  response: NextResponse,
) {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = "";
  const redirect = NextResponse.redirect(url);
  for (const cookie of response.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  return redirect;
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

  // `pnpm dev` only: sign in as the shared dev account and skip /login,
  // unless you signed out to use your own account.
  const devLoginOff = request.cookies.get(DEV_LOGIN_OFF_COOKIE)?.value === "off";
  if (isDevLoginOn() && !devLoginOff) {
    if (!isSignedIn) {
      isSignedIn = await signInAsDev(supabase);
    }
    if (isSignedIn && request.nextUrl.pathname.startsWith("/login")) {
      return redirectKeepingCookies(request, "/", response);
    }
  }

  if (!isSignedIn && !isPublic) {
    return redirectKeepingCookies(request, "/login", response);
  }

  return response;
}
