"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, err, run };
}

/** Record the insurer's decision: full, partial (patient pays the rest) or rejected. */
export function DecideClaim({ id, claimed }: { id: string; claimed: number }) {
  const { busy, err, run } = useAction();
  const [mode, setMode] = useState<"APPROVED" | "PARTIAL" | "REJECTED">("APPROVED");
  const [amount, setAmount] = useState(String(claimed));
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row wrap" style={{ gap: 6 }}>
        <select className="input" style={{ height: 32 }} value={mode} onChange={(e) => { setMode(e.target.value as typeof mode); setAmount(e.target.value === "PARTIAL" ? String(Math.round(claimed * 0.8)) : String(claimed)); }}>
          <option value="APPROVED">Approved in full</option>
          <option value="PARTIAL">Partly approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
        {mode === "PARTIAL" && <input className="input mono" style={{ height: 32, width: 90 }} value={amount} onChange={(e) => setAmount(e.target.value)} title="Approved amount (AED)" />}
        <input className="input" style={{ height: 32, width: 120 }} placeholder={mode === "REJECTED" ? "Reason" : "Insurer ref."} value={mode === "REJECTED" ? note : ref} onChange={(e) => (mode === "REJECTED" ? setNote(e.target.value) : setRef(e.target.value))} />
        <button className="btn sm" disabled={busy} onClick={() => run(() => api("POST", `/admin/claims/${id}/decide`, { status: mode, approvedAmount: mode === "PARTIAL" ? Number(amount) : undefined, reference: ref || undefined, note: note || undefined }))}>Save</button>
      </div>
      {err && <span className="err">{err}</span>}
    </div>
  );
}

export function ClaimPaid({ id }: { id: string }) {
  const { busy, err, run } = useAction();
  return (<span className="row"><button className="btn sm ghost" disabled={busy} onClick={() => run(() => api("POST", `/admin/claims/${id}/paid`))}>Insurer paid</button>{err && <span className="err">{err}</span>}</span>);
}

export function RefundDecision({ id }: { id: string }) {
  const { busy, err, run } = useAction();
  return (
    <span className="row" style={{ gap: 6 }}>
      <button className="btn sm" disabled={busy} onClick={() => run(() => api("POST", `/admin/refunds/${id}/complete`))}>Refund now</button>
      <button className="btn sm danger" disabled={busy} onClick={() => { const note = prompt("Why is this refund declined?"); if (note) void run(() => api("POST", `/admin/refunds/${id}/reject`, { note })); }}>Decline</button>
      {err && <span className="err">{err}</span>}
    </span>
  );
}

/** Refund part or all of a paid invoice through the payment gateway. */
export function RefundButton({ invoiceId, max }: { invoiceId: string; max: number }) {
  const { busy, err, run } = useAction();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(max));
  const [reason, setReason] = useState("");
  if (!open) return <button className="btn sm ghost" onClick={() => setOpen(true)}>Refund</button>;
  return (
    <span className="row wrap" style={{ gap: 6 }}>
      <input className="input mono" style={{ height: 30, width: 80 }} value={amount} onChange={(e) => setAmount(e.target.value)} title={`Up to AED ${max}`} />
      <input className="input" style={{ height: 30, width: 150 }} placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      <button className="btn sm" disabled={busy || reason.length < 2} onClick={() => run(() => api("POST", `/admin/invoices/${invoiceId}/refunds`, { amount: Number(amount), reason }))}>Refund</button>
      <button className="btn sm ghost" onClick={() => setOpen(false)}>×</button>
      {err && <span className="err">{err}</span>}
    </span>
  );
}
