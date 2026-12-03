import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const protectedPrefixes = ["/integrations", "/new", "/data", "/monitoring", "/infra", "/alerts", "/army", "/audit", "/settings", "/runs"];

function isProtected(pathname: string): boolean {
  return protectedPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function hasSession(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => {
    const name = cookie.name.startsWith("__Secure-") ? cookie.name.slice("__Secure-".length) : cookie.name;
    return name === "better-auth.session_token" || name.startsWith("better-auth.session_token.");
  });
}

export function proxy(request: NextRequest) {
  if (!isProtected(request.nextUrl.pathname) || hasSession(request)) return NextResponse.next();
  return NextResponse.redirect(new URL("/", request.url));
}

export const config = {
  matcher: ["/integrations/:path*", "/new", "/new/:path*", "/data", "/data/:path*", "/monitoring", "/monitoring/:path*", "/infra", "/infra/:path*", "/alerts", "/alerts/:path*", "/army", "/army/:path*", "/audit", "/audit/:path*", "/settings", "/settings/:path*", "/runs/:path*"],
};
