import { convexAuthNextjsMiddleware, nextjsMiddlewareRedirect } from "@convex-dev/auth/nextjs/server";
import { NextResponse, type NextRequest, type NextFetchEvent } from "next/server";

// Next.js 16 uses proxy.ts; the Convex helper retains its middleware name.
const authMiddleware = convexAuthNextjsMiddleware(async (request, { convexAuth }) => {
  if (["/auth", "/signin", "/signup"].includes(request.nextUrl.pathname) && await convexAuth.isAuthenticated()) {
    return nextjsMiddlewareRedirect(request, "/");
  }
});

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  // The recovery route cannot wait behind the refresh it is meant to recover.
  // It has its own same-origin check and only expires local auth cookies.
  if (request.nextUrl.pathname === "/api/session/reset" && request.method === "POST") return NextResponse.next();
  return authMiddleware(request, event);
}

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/api/:path*"],
};
