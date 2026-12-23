/** Security page: the block list, who is failing to sign in, and blocking / unblocking addresses. */
import { db } from "../db";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { badRequest, notFound } from "../errors";
import { neverBlock, normIp, refreshBlocks } from "../firewall";
import { LIMITS } from "../security";

export async function securityOverview() {
  const now = new Date();
  const day = new Date(Date.now() - 86400000);
  const [active, recent, failures, locked] = await Promise.all([
    db.ipBlock.findMany({ where: { liftedAt: null, OR: [{ until: null }, { until: { gt: now } }] }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.ipBlock.findMany({ where: { OR: [{ liftedAt: { not: null } }, { until: { lte: now } }], createdAt: { gt: new Date(Date.now() - 30 * 86400000) } }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.loginAttempt.groupBy({ by: ["ip"], where: { success: false, createdAt: { gt: day }, ip: { not: null }, kind: { not: "forgot" } }, _count: { _all: true }, _max: { createdAt: true }, orderBy: { _count: { ip: "desc" } }, take: 25 }),
    db.loginAttempt.groupBy({ by: ["key"], where: { success: false, createdAt: { gt: new Date(Date.now() - LIMITS.account.minutes * 60000) }, key: { not: { startsWith: "(" } } }, _count: { _all: true }, having: { key: { _count: { gte: LIMITS.account.max } } } }),
  ]);
  const accountsTried = await Promise.all(failures.map(async (f) => (await db.loginAttempt.findMany({ where: { ip: f.ip, success: false, createdAt: { gt: day } }, distinct: ["key"], select: { key: true }, take: 50 })).length));
  const users = await db.user.findMany({ where: { id: { in: [...active, ...recent].flatMap((b) => [b.byId, b.liftedById]).filter(Boolean) as string[] } }, select: { id: true, name: true } });
  const who = (id: string | null) => users.find((u) => u.id === id)?.name ?? null;
  const shape = (b: (typeof active)[number]) => ({ id: b.id, ip: b.ip, reason: b.reason, auto: b.auto, until: b.until, createdAt: b.createdAt, by: who(b.byId), liftedAt: b.liftedAt, liftedBy: who(b.liftedById) });
  return {
    blocks: active.map(shape),
    history: recent.map(shape),
    attackers: failures.map((f, i) => ({ ip: f.ip!, failures: f._count._all, accounts: accountsTried[i], last: f._max.createdAt, blocked: active.some((b) => b.ip === f.ip) })),
    lockedAccounts: locked.map((l) => ({ key: l.key, failures: l._count._all })),
    failed24h: failures.reduce((t, f) => t + f._count._all, 0),
  };
}

export async function addBlock(u: AuthUser, input: { ip: string; minutes: number | null; reason?: string | null }, callerIp: string | null) {
  const ip = normIp(input.ip);
  if (!ip) throw badRequest("Enter a valid IP address, e.g. 203.0.113.7");
  if (ip === normIp(callerIp)) throw badRequest("That's the address you are using right now — blocking it would lock you out");
  if (neverBlock(ip)) throw badRequest("This address is on the “Never block” list in Settings → Security");
  const b = await db.ipBlock.create({ data: { ip, reason: input.reason?.trim() || "Blocked by an admin", auto: false, until: input.minutes ? new Date(Date.now() + input.minutes * 60000) : null, byId: u.id } });
  await audit(u.id, "block", "IpBlock", b.id, { ip, minutes: input.minutes }, callerIp);
  await refreshBlocks(true);
  return { id: b.id };
}

export async function liftBlock(u: AuthUser, id: string, callerIp: string | null) {
  const b = await db.ipBlock.findUnique({ where: { id } });
  if (!b) throw notFound("Block");
  // lift every active block of this address, so it really is let in
  await db.ipBlock.updateMany({ where: { ip: b.ip, liftedAt: null }, data: { liftedAt: new Date(), liftedById: u.id } });
  await db.loginAttempt.deleteMany({ where: { ip: b.ip, success: false } }); // fresh start for its sign-in limits
  await audit(u.id, "unblock", "IpBlock", id, { ip: b.ip }, callerIp);
  await refreshBlocks(true);
  return { ok: true };
}
