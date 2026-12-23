import { NextResponse, type NextRequest } from "next/server";

/**
 * CORS for /api/v1 — the native apps don't need it, but a browser client on another origin
 * (a web preview, or the website on a different domain) does. Set CORS_ORIGINS in production.
 */
const allowed = (process.env.CORS_ORIGINS ?? "*").split(",").map((s) => s.trim());
const dev = process.env.NODE_ENV !== "production";
/** In development, also allow the Expo web preview and other pages on this computer or the local network. */
const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/;

export function proxy(req: NextRequest) {
  const origin = req.headers.get("origin");
  // Named origins (and local ones in development) may send the sign-in cookie; "*" only allows
  // anonymous calls — another website can never act as a signed-in user.
  const trusted = !!origin && (allowed.includes(origin) || (dev && local.test(origin)));
  const ok = !!origin && (trusted || allowed.includes("*"));
  const headers: Record<string, string> = ok
    ? {
        "access-control-allow-origin": origin!,
        ...(trusted ? { "access-control-allow-credentials": "true" } : {}),
        "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        "access-control-allow-headers": "content-type,authorization",
        "access-control-max-age": "600",
        vary: "origin",
      }
    : {};
  if (req.method === "OPTIONS") return new NextResponse(null, { status: 204, headers });
  const res = NextResponse.next();
  for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
  return res;
}

export const config = { matcher: "/api/:path*" };
