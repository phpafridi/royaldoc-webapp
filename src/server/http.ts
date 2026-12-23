import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { fieldErrors, friendlyZod } from "./friendly";
import { ApiError, badRequest, forbidden, unauthorized } from "./errors";
import { authFromHeaders, readCookie, SESSION_COOKIE, type AuthUser } from "./auth";
import { clientIp, CSRF_COOKIE, csrfOk, sameSite } from "./security";
import { toJson } from "./serialize";
import { captureError } from "./monitor";
import { ensureSettings } from "./settings";

export type Ctx<P = Record<string, string>> = {
  req: NextRequest;
  params: P;
  user: AuthUser | null;
  ip: string | null;
};

type Handler<P> = (ctx: Ctx<P>) => Promise<unknown>;

/** Wraps a route handler: auth, JSON output, error mapping. */
export function route<P = Record<string, string>>(handler: Handler<P>, opts: { auth?: boolean } = { auth: true }) {
  return async (req: NextRequest, context: { params: Promise<P> }) => {
    try {
      await ensureSettings();
      const user = await authFromHeaders(req.headers);
      if (opts.auth !== false && !user) throw unauthorized();
      // CSRF: requests signed in with the web cookie (not a bearer token) that change data must carry the
      // matching x-csrf-token header and come from our own site.
      const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      const viaCookie = !!user && !req.headers.get("authorization") && !!readCookie(req.headers.get("cookie"), SESSION_COOKIE);
      if (unsafe && viaCookie && opts.auth !== false && !csrfOk(req.headers, readCookie(req.headers.get("cookie"), CSRF_COOKIE))) {
        throw forbidden("Security check failed (CSRF). Reload the page — or sign in again if this keeps happening.");
      }
      // Sign-in, forgot/reset password: only from our own site (stops login CSRF from other websites).
      if (unsafe && opts.auth === false && !sameSite(req.headers)) throw forbidden("Requests from other websites are not allowed.");
      const params = (await context?.params) ?? ({} as P);
      const ip = clientIp(req.headers);
      const out = await handler({ req, params, user, ip });
      if (out instanceof Response) return out;
      return NextResponse.json(toJson(out ?? { ok: true }));
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/** Common setup problems, explained (shown to the app instead of "Something went wrong"). */
function databaseProblem(e: unknown): string | null {
  const err = e as { code?: string; message?: string; name?: string };
  const msg = String(err?.message ?? "");
  if (err?.code === "P1001" || /Can't reach database server|ECONNREFUSED|connect ECONN/i.test(msg))
    return "The server can't reach its database. Start PostgreSQL (Windows: Services → postgresql → Start) and check DATABASE_URL in platform/.env.";
  if (err?.code === "P1000" || /Authentication failed against database/i.test(msg))
    return "Database password is wrong. Check the password in DATABASE_URL in platform/.env.";
  if (err?.code === "P1003" || /Database .* does not exist/i.test(msg))
    return "The database doesn't exist yet. In the platform folder run: npx prisma migrate deploy, then npx tsx prisma/seed.ts";
  if (err?.code === "P2021" || err?.code === "P2022" || /does not exist in the current database|column .* does not exist|relation .* does not exist/i.test(msg))
    return "The database is out of date. In the platform folder run: npx prisma migrate deploy (then npx tsx prisma/seed.ts) and restart npm run dev.";
  return null;
}

export function errorResponse(e: unknown) {
  if (e instanceof ApiError) {
    return NextResponse.json({ error: { code: e.code, message: e.message, details: e.details } }, { status: e.status });
  }
  if (e instanceof ZodError) {
    return NextResponse.json(
      { error: { code: "validation", message: friendlyZod(e), fields: fieldErrors(e), details: e.issues } },
      { status: 422 },
    );
  }
  const db = databaseProblem(e);
  if (db) {
    console.error(`[db] ${db}`);
    return NextResponse.json({ error: { code: "database", message: db } }, { status: 503 });
  }
  void captureError(e, { where: "api" });
  return NextResponse.json({ error: { code: "server_error", message: "Something went wrong on the server. Details are in the server window and in App errors." } }, { status: 500 });
}

export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest("Body must be JSON");
  }
  return schema.parse(raw);
}

export function query(req: NextRequest) {
  return req.nextUrl.searchParams;
}
