import { NextResponse, type NextRequest } from "next/server";

import { SESSION_COOKIE_NAME } from "@/lib/constants";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/activity",
  "/kanban",
  "/journal",
  "/analytics",
  "/settings",
];

/**
 * Applies defensive HTTP security headers consistently across pass-through and
 * redirect responses, adding `X-Robots-Tag` on protected routes and redirects.
 */
export function applySecurityHeaders(
  response: NextResponse,
  isProtected: boolean,
): NextResponse {
  // Security headers (Section 13)
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");

  if (isProtected) {
    // Prevent search engines or shared proxies from caching private workspace pages
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }

  return response;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  if (isProtected) {
    const hasSessionCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (!hasSessionCookie) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return applySecurityHeaders(NextResponse.redirect(loginUrl), true);
    }
  }

  return applySecurityHeaders(NextResponse.next(), isProtected);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
