import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { toJson } from "@/server/serialize";
import { ServicesEditor, type ServiceRow } from "./ServicesEditor";
import { PriceEdit } from "./PriceEdit";
import { ActiveSwitch } from "./ActiveSwitch";
import { ref } from "../../_lib/format";

export default async function Catalogue() {
  await requireStaff(["ADMIN"]);
  const [services, tests] = await Promise.all([
    db.service.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { bookings: true } } } }),
    db.labTest.findMany({ include: { components: { orderBy: { sortOrder: "asc" } }, _count: { select: { orderItems: true } } }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
  ]);
  return (
    <>
      <div className="top"><div><h1>Services &amp; tests</h1><p>Everything patients can book and clinicians can order. Prices apply to new bookings and lab bills.</p></div></div>
      <ServicesEditor services={toJson(services) as ServiceRow[]} />

      <div className="card" style={{ padding: 8, marginTop: 18 }}>
        <div className="row between" style={{ padding: "8px 10px 4px" }}>
          <h3 style={{ margin: 0 }}>Lab tests <small>{tests.filter((t) => t.active).length} active · clinicians can add any active test during a visit</small></h3>
          <Link className="btn" href="/admin/catalogue/tests/new">+ Add lab test</Link>
        </div>
        <table className="t">
          <thead><tr><th>Code</th><th>Test</th><th>Sample</th><th>Measures (normal range)</th><th>Turnaround</th><th className="num">Price (AED)</th><th>On</th><th /></tr></thead>
          <tbody>
            {tests.map((t) => (
              <tr key={t.id} style={{ opacity: t.active ? 1 : 0.5 }}>
                <td><span className="tag">{t.code}</span></td>
                <td><b>{t.name}</b>{t.nameAr && <div className="muted small" dir="rtl">{t.nameAr}</div>}</td>
                <td>{t.sampleType}</td>
                <td className="small" style={{ maxWidth: 380 }}>{t.components.map((c) => `${c.name} (${ref({ refLow: c.refLow, refHigh: c.refHigh, refText: c.refText, unit: c.unit })})`).join(" · ")}</td>
                <td>{t.turnaroundHours} h</td>
                <td className="num"><PriceEdit kind="lab-tests" id={t.id} value={Number(t.priceAed)} /></td>
                <td><ActiveSwitch kind="lab-tests" id={t.id} active={t.active} /></td>
                <td className="num"><Link className="btn sm ghost" href={`/admin/catalogue/tests/${t.id}`}>Edit</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
