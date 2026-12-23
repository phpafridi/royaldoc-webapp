import { blockedReason } from "./firewall";
import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { z } from "zod";
import { readCookie, SESSION_COOKIE, verifyToken, type AuthUser } from "./auth";
import { env } from "./env";
import { room, setIo } from "./realtime";
import { assertBookingAccess } from "./services/access";
import { recordLocation, setDuty } from "./services/bookings";
import { ApiError } from "./errors";

type Ack = (res: { ok: true; data?: unknown } | { ok: false; error: string }) => void;
type SocketData = { user: AuthUser };

const locationSchema = z.object({
  lat: z.number(),
  lng: z.number(),
  heading: z.number().nullish(),
  speed: z.number().nullish(),
  bookingId: z.string().nullish(),
});

/**
 * Socket.IO on the same HTTP server as Next.js.
 * Clients authenticate with the same JWT as the REST API:
 *   mobile: io(URL, { auth: { token } })      web admin: session cookie
 */
export async function attachSocketServer(http: HttpServer) {
  const io = new Server<Record<string, never>, Record<string, never>, Record<string, never>, SocketData>(http, {
    path: "/socket.io",
    cors: {
      origin: env.corsOrigins.includes("*") || !env.isProd ? true : env.corsOrigins, // any origin in development (Expo web preview)
      credentials: true,
    },
    pingInterval: 20000,
    pingTimeout: 20000,
    connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000 },
  });

  // Horizontal scaling: share rooms across instances through Redis when REDIS_URL is set.
  if (env.redisUrl) {
    const { createClient } = await import("redis");
    const { createAdapter } = await import("@socket.io/redis-adapter");
    const pub = createClient({ url: env.redisUrl });
    const sub = pub.duplicate();
    await Promise.all([pub.connect(), sub.connect()]);
    io.adapter(createAdapter(pub, sub));
    console.log("[socket] redis adapter on");
  }

  io.use(async (socket, next) => {
    if (blockedReason(String(socket.handshake.headers["x-rd-client-ip"] ?? socket.handshake.address))) return next(new Error("blocked"));
    const token = (socket.handshake.auth?.token as string | undefined) ?? readCookie(socket.handshake.headers.cookie, SESSION_COOKIE);
    const user = await verifyToken(token);
    if (!user) return next(new Error("unauthorized"));
    socket.data.user = user;
    next();
  });

  io.on("connection", (socket: Socket) => {
    const user = (socket.data as SocketData).user;
    socket.join([room.user(user.id), room.role(user.role)]);
    if (user.role === "ADMIN" || user.role === "DISPATCHER" || user.role === "FINANCE" || user.role === "LAB") socket.join(room.ops);

    const safe = (fn: (payload: unknown) => Promise<unknown>) => async (payload: unknown, ack?: Ack) => {
      try {
        const data = await fn(payload);
        ack?.({ ok: true, data });
      } catch (e) {
        ack?.({ ok: false, error: e instanceof ApiError ? e.message : e instanceof z.ZodError ? "invalid payload" : "error" });
      }
    };

    // Watch one booking live (patient tracking screen, clinician job screen, admin detail page).
    socket.on("booking:watch", safe(async (p) => {
      const { bookingId } = z.object({ bookingId: z.string() }).parse(p);
      await assertBookingAccess(user, bookingId);
      await socket.join(room.booking(bookingId));
      return { watching: bookingId };
    }));
    socket.on("booking:unwatch", safe(async (p) => {
      const { bookingId } = z.object({ bookingId: z.string() }).parse(p);
      await socket.leave(room.booking(bookingId));
    }));

    // Clinician app streams GPS while on duty / on the way.
    socket.on("clinician:location", safe(async (p) => recordLocation(user, locationSchema.parse(p))));
    socket.on("clinician:duty", safe(async (p) => setDuty(user, z.object({ onDuty: z.boolean() }).parse(p).onDuty)));
  });

  setIo(io);
  console.log("[socket] ready on /socket.io");
  return io;
}
