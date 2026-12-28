import { NextResponse } from "next/server";

// Recovery must not depend on a working Convex connection or token refresh.
// This clears browser credentials only; it does not delete/revoke the account.
export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const response = NextResponse.json({ reset: true }, { headers: { "Cache-Control": "no-store" } });
  for (const prefix of ["", "__Host-"]) {
    for (const name of ["JWT", "RefreshToken", "OAuthVerifier"]) {
      response.cookies.set(`${prefix}__convexAuth${name}`, "", { path: "/", httpOnly: true, sameSite: "lax", secure: prefix === "__Host-", maxAge: 0 });
    }
  }
  return response;
}
