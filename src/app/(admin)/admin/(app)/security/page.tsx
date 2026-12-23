import Link from "next/link";
import { headers } from "next/headers";
import { requireStaff } from "@/server/session";
import { clientIp } from "@/server/security";
import { securityOverview } from "@/server/services/securityAdmin";
import { S } from "@/server/settings";
import { db } from "@/server/db";
import { ActionButton } from "../../_components/biz";
import { BlockForm } from "./BlockForm";

const when = (d: Date | null) => (d ? d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" }) : "—");

export default async function Security() {
  await requireStaff(["ADMIN"]);
  const myIp = clientIp(await headers());
  const o = await securityOverview();
  const auto = (await db.setting.findUnique({ where: { key: "security.autoBlock" } }))?.value !== "false";
  void S;
  return (
    <>
      <div className="top">
        <div>
          <h1>Security</h1>
          <p>Blocked network addresses, failed sign-ins and locked accounts. Attacks are blocked automatically; you can also block or unblock by hand.</p>
        </div>
        <Link className="btn ghost" href="/admin/settings#security">Security settings</Link>
      </div>

      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card kpi gold"><div className="l">Blocked now</div><div className="v">{o.blocks.length}</div><div className="s">{o.blocks.filter((b) => b.auto).length} automatic · {o.blocks.filter((b) => !b.auto).length} by admins</div></div>
        <div className="card kpi"><div className="l">Failed sign-ins (24 h)</div><div className="v">{o.failed24h}</div><div className="s">from {o.attackers.length} address{o.attackers.length === 1 ? "" : "es"}</div></div>
        <div className="card kpi"><div className="l">Accounts locked now</div><div className="v" style={{ color: o.lockedAccounts.length ? "var(--amber)" : undefined }}>{o.lockedAccounts.length}</div><div className="s">5 wrong passwords → 15 min</div></div>
        <div className="card kpi"><div className="l">Automatic blocking</div><div className="v" style={{ color: auto ? "var(--green)" : "var(--red)" }}>{auto ? "On" : "Off"}</div><div className="s"><Link href="/admin/settings#security">change in Settings</Link></div></div>
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Block an address</h3>
        <BlockForm myIp={myIp} />
      </div>

      <div className="card" style={{ padding: 8, marginBottom: 14 }}>
        <div style={{ padding: "8px 10px" }}><b>Blocked addresses</b><div className="muted small">Refused on every page, the app and the live connection.</div></div>
        <table className="t">
          <thead><tr><th>Address</th><th>Why</th><th>Since</th><th>Until</th><th /></tr></thead>
          <tbody>
            {o.blocks.map((b) => (
              <tr key={b.id}>
                <td className="mono"><b>{b.ip}</b></td>
                <td>{b.reason}<div className="muted small">{b.auto ? <span className="tag red">automatic</span> : `by ${b.by ?? "an admin"}`}</div></td>
                <td className="small">{when(b.createdAt)}</td>
                <td className="small">{b.until ? when(b.until) : <span className="tag gray">until removed</span>}</td>
                <td><ActionButton label="Unblock" method="DELETE" path={`/admin/security/blocks/${b.id}`} confirmText={`Unblock ${b.ip}? It can use the platform again straight away.`} /></td>
              </tr>
            ))}
            {!o.blocks.length && <tr><td colSpan={5} className="empty">No address is blocked right now.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="grid g2" style={{ marginBottom: 14, alignItems: "start" }}>
        <div className="card" style={{ padding: 8 }}>
          <div style={{ padding: "8px 10px" }}><b>Failed sign-ins by address (24 h)</b><div className="muted small">Many accounts from one address usually means password guessing.</div></div>
          <table className="t">
            <thead><tr><th>Address</th><th className="num">Failed</th><th className="num">Accounts tried</th><th>Last</th><th /></tr></thead>
            <tbody>
              {o.attackers.map((a) => (
                <tr key={a.ip}>
                  <td className="mono">{a.ip}{a.ip === myIp && <div className="muted small">you</div>}</td>
                  <td className="num" style={{ color: a.failures >= 30 ? "var(--red)" : undefined }}><b>{a.failures}</b></td>
                  <td className="num">{a.accounts}</td>
                  <td className="small">{when(a.last)}</td>
                  <td>{a.blocked ? <span className="tag red">blocked</span> : a.ip !== myIp ? <ActionButton label="Block 24 h" path="/admin/security/blocks" body={{ ip: a.ip, minutes: 1440, reason: `${a.failures} failed sign-ins` }} /> : null}</td>
                </tr>
              ))}
              {!o.attackers.length && <tr><td colSpan={5} className="empty">No failed sign-ins in the last 24 hours.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h3>Accounts locked now</h3>
          {o.lockedAccounts.length ? o.lockedAccounts.map((l) => <div key={l.key} className="row between" style={{ padding: "6px 0", borderTop: "1px solid var(--line)" }}><span className="mono">{l.key}</span><span className="tag amber">{l.failures} wrong passwords</span></div>) : <p className="muted small">None. An account locks for 15 minutes after 5 wrong passwords (1 hour after 10 in a day). It unlocks by itself.</p>}
          <h3 style={{ marginTop: 18 }}>How the platform is protected</h3>
          <ul className="small sec-list">
            <li><b>Passwords:</b> stored as bcrypt hashes; accounts lock after 5 wrong tries; the same message for wrong username or password.</li>
            <li><b>Networks:</b> 30 failed sign-ins in 15 min → refused; 60 in an hour → blocked for an hour (a day for repeat offenders).</li>
            <li><b>Floods & scanners:</b> over 900 requests a minute, or probing for files like /.env or /wp-admin, gets the address blocked.</li>
            <li><b>Injection:</b> every database query is parameterised; everything people type is shown as text, never run as code.</li>
            <li><b>Sessions:</b> HttpOnly, SameSite=Strict cookies with a CSRF token; changing a password signs out every other device.</li>
            <li><b>Browser policy:</b> scripts only from this site, no framing by other sites, uploads checked by content.</li>
          </ul>
        </div>
      </div>

      {o.history.length > 0 && (
        <div className="card" style={{ padding: 8 }}>
          <div style={{ padding: "8px 10px" }}><b>Recent blocks that ended (30 days)</b></div>
          <table className="t">
            <thead><tr><th>Address</th><th>Why</th><th>From</th><th>Ended</th></tr></thead>
            <tbody>
              {o.history.map((b) => <tr key={b.id}><td className="mono">{b.ip}</td><td className="small">{b.reason}{b.auto ? " · automatic" : ""}</td><td className="small">{when(b.createdAt)}</td><td className="small">{b.liftedAt ? `unblocked ${when(b.liftedAt)}${b.liftedBy ? ` by ${b.liftedBy}` : ""}` : `expired ${when(b.until)}`}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
