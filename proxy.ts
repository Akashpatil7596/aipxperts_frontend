import { NextResponse, type NextRequest } from "next/server";

/** Must match TOKEN_COOKIE in lib/session.ts (proxy code can't share modules). */
const TOKEN_COOKIE = "cms_token";
const PUBLIC_PATHS = ["/login"];

/**
 * A fast first gate: no token cookie, no protected page. It only checks that
 * a cookie exists (the cookie expires with the JWT). The API verifies the
 * token on every request, and a 401 there signs the user out.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasToken = Boolean(request.cookies.get(TOKEN_COOKIE)?.value);
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  if (!hasToken && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }

  if (hasToken && isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Everything except Next internals and files with an extension (favicon, images…).
    "/((?!_next/static|_next/image|.*\\.[\\w]+$).*)",
  ],
};
