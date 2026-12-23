"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { useAction } from "../../_components/biz";

export function NewRun({ month }: { month: string }) {
  const [m, setM] = useState(month);
  const { busy, err, run, router } = useAction();
  return (
    <div className="row"><input className="input" type="month" value={m} onChange={(e) => setM(e.target.value)} /><button className="btn gold" disabled={busy} onClick={() => run(() => api<{ id: string }>("POST", "/hr/payroll", { month: m }), (r) => router.push(`/admin/payroll/${r.id}`))}>{busy ? "Calculating…" : "Calculate payroll"}</button>{err && <span className="err">{err}</span>}</div>
  );
}

