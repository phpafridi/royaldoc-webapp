import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { LiveProvider, LiveRefresh } from "../_components/Live";
import { Nav } from "../_components/Nav";
import { ChangePassword } from "../_components/ChangePassword";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireStaff();
  const me = await db.user.findUnique({ where: { id: user.id }, select: { mustChangePassword: true } });
  if (me?.mustChangePassword) {
    return (
      <div className="login">
        <div className="card" style={{ width: 440, padding: 30 }}>
          <img className="brand-logo" src="/brand/logo.png" alt="Royal Doctor" style={{ width: 210, display: "block", margin: "0 auto 14px" }} />
          <h2 style={{ color: "var(--navy)", fontSize: 21 }}>Choose your own password</h2>
          <p className="muted" style={{ marginTop: 4 }}>You signed in with a temporary password. Set a new one to continue.</p>
          <ChangePassword forced />
        </div>
      </div>
    );
  }
  const dayAgo = new Date(Date.now() - 86400000);
  const admin = user.role === "ADMIN";
  const [requests, labs, unpaid, claims, refunds, support, errors, leads, overdue, stockAlerts, blocked] = await Promise.all([
    db.booking.count({ where: { status: "REQUESTED" } }),
    db.labOrder.count({ where: { status: { in: ["COLLECTED", "IN_LAB"] } } }),
    db.invoice.count({ where: { status: "ISSUED" } }),
    db.insuranceClaim.count({ where: { status: "SUBMITTED" } }),
    db.refund.count({ where: { status: "PENDING" } }),
    db.supportThread.count({ where: { status: "OPEN", staffUnread: { gt: 0 } } }),
    db.clientError.count({ where: { createdAt: { gt: dayAgo } } }),
    admin ? db.lead.count({ where: { stage: "NEW" } }) : 0,
    admin ? db.salesInvoice.count({ where: { status: "OPEN", dueDate: { lt: new Date() } } }) : 0,
    admin ? db.stockBatch.count({ where: { qty: { gt: 0 }, expiry: { lt: new Date() } } }) : 0,
    admin ? db.ipBlock.count({ where: { liftedAt: null, auto: true, createdAt: { gt: dayAgo }, OR: [{ until: null }, { until: { gt: new Date() } }] } }) : 0,
  ]);
  return (
    <LiveProvider>
      <div className="shell">
        <Nav role={user.role} name={user.name} counts={{ requests, labs, unpaid, finance: claims + refunds, support, errors, leads, overdue, stockAlerts, blocked }} />
        <main className="main">{children}</main>
      </div>
      <LiveRefresh events={["booking:new", "kpi:changed", "support:message"]} />
    </LiveProvider>
  );
}
