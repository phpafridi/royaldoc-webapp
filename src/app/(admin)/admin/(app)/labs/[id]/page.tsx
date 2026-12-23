import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { labOrderInclude } from "@/server/services/labs";
import { toJson } from "@/server/serialize";
import { LiveRefresh } from "../../../_components/Live";
import { ResultsForm, type OrderJson } from "./ResultsForm";
import { ReportFiles, type FileJson } from "./ReportFiles";
import { age, dateTime } from "../../../_lib/format";

export default async function LabOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStaff(["ADMIN", "LAB", "DISPATCHER"]);
  const { id } = await params;
  const o = await db.labOrder.findUnique({ where: { id }, include: labOrderInclude });
  if (!o) notFound();
  const editable = ["ADMIN", "LAB"].includes(user.role) && !["REVIEWED", "CANCELLED"].includes(o.status);
  return (
    <>
      <div className="top">
        <div>
          <div className="row"><Link href="/admin/labs" className="muted">Lab results</Link><span className="muted">/</span></div>
          <h1>{o.code} <span className="tag" style={{ fontSize: 14 }}>{o.status.toLowerCase().replace("_", " ")}</span></h1>
          <p>{o.patient.name} · {age(o.patient.dob) ?? "—"} · {o.patient.gender ?? "—"} · collected {dateTime(o.collectedAt)} · ordered by {o.orderedBy.name}{o.booking ? <> · <Link href={`/admin/bookings/${o.booking.id}`}>{o.booking.code}</Link></> : null}</p>
        </div>
      </div>
      <LiveRefresh events={["lab:updated"]} />
      <ReportFiles orderId={o.id} files={toJson(o.files) as FileJson[]} canEdit={["ADMIN", "LAB"].includes(user.role) && o.status !== "CANCELLED"} released={["RESULTED", "REVIEWED"].includes(o.status)} />
      <ResultsForm order={toJson(o) as OrderJson} editable={editable} fileCount={o.files.length} />
      {o.reviewNote && <div className="card" style={{ marginTop: 18, background: "var(--gold-soft)" }}><h3>Doctor&apos;s review · {o.reviewedBy?.name}</h3><p style={{ margin: 0 }}>{o.reviewNote}</p></div>}
    </>
  );
}
