/**
 * Emergency unblock, run on the server itself:  npm run unblock -- 203.0.113.7
 * With no address it lists what is blocked. Also clears that address's failed sign-ins.
 * The running platform picks the change up within 5 seconds.
 */
import "dotenv/config";
import { db } from "../src/server/db";
import { normIp } from "../src/server/firewall";

async function main() {
  const arg = process.argv[2];
  const now = new Date();
  if (!arg) {
    const rows = await db.ipBlock.findMany({ where: { liftedAt: null, OR: [{ until: null }, { until: { gt: now } }] }, orderBy: { createdAt: "desc" } });
    console.log(rows.length ? rows.map((r) => `${r.ip.padEnd(40)} ${r.reason}  (until ${r.until?.toISOString() ?? "removed"})`).join("\n") : "Nothing is blocked.");
    console.log("\nUnblock one with:  npm run unblock -- <ip>     (or  npm run unblock -- all)");
    return;
  }
  const ip = arg === "all" ? null : normIp(arg);
  if (arg !== "all" && !ip) throw new Error(`Not an IP address: ${arg}`);
  const where = { liftedAt: null, ...(ip ? { ip } : {}) };
  const n = await db.ipBlock.updateMany({ where, data: { liftedAt: now } });
  const a = await db.loginAttempt.deleteMany({ where: { success: false, ...(ip ? { ip } : {}) } });
  console.log(`Unblocked ${n.count} block(s)${ip ? ` for ${ip}` : ""}; cleared ${a.count} failed sign-in(s). Takes effect within 5 seconds.`);
}
main().then(() => process.exit(0), (e) => { console.error(e.message ?? e); process.exit(1); });
