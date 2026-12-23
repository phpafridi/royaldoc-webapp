import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { toJson } from "@/server/serialize";
import { TestEditor, type TestJson } from "./TestEditor";

export default async function EditTest({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const test =
    id === "new"
      ? null
      : await db.labTest.findUnique({ where: { id }, include: { components: { orderBy: { sortOrder: "asc" } }, _count: { select: { orderItems: true } } } });
  if (id !== "new" && !test) notFound();
  return (
    <>
      <div className="top">
        <div>
          <div className="row"><Link href="/admin/catalogue" className="muted">Services &amp; tests</Link><span className="muted">/</span></div>
          <h1>{test ? (test.name.startsWith(test.code) ? test.name : `${test.code} · ${test.name}`) : "New lab test"}</h1>
          <p>{test ? `Ordered ${test._count.orderItems} time(s). Released results keep the name, unit and range they were reported with.` : "Each value the lab reports gets a unit and a normal range, so results are flagged High/Low automatically."}</p>
        </div>
      </div>
      <TestEditor test={test ? (toJson(test) as TestJson) : null} />
    </>
  );
}
