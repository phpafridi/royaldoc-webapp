"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";

/** Finance: record a payment received outside the app (cash, card machine, insurance settlement). */
export function MarkPaid({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const [method, setMethod] = useState("CASH");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <span className="row" style={{ gap: 6 }}>
      <select className="input" style={{ height: 30, padding: "0 8px" }} value={method} onChange={(e) => setMethod(e.target.value)}>
        <option value="CASH">Cash</option>
        <option value="CARD">Card machine</option>
        <option value="INSURANCE">Insurance</option>
      </select>
      <button
        className="btn sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await api("POST", `/invoices/${invoiceId}/mark-paid`, { method });
            router.refresh();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Mark paid
      </button>
      {err && <span className="err">{err}</span>}
    </span>
  );
}
