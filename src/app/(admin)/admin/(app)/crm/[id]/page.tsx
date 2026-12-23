import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, dateTime, day } from "../../../_lib/format";
import { StageSelect } from "../Forms";
import { EditLead, LogActivity, QuoteFromLead } from "./Client";
import { BookVisit } from "./BookVisit";

const ICON: Record<string, string> = { visit: "⌂", call: "☎", whatsapp: "✆", email: "✉", meeting: "◉", note: "✎", stage: "➜", form: "✦" };
const KIND: Record<string, string> = { visit: "Visit booked", call: "Call", whatsapp: "WhatsApp", email: "Email", meeting: "Meeting", note: "Note", form: "Form" };
const OUTCOME: Record<string, string> = { answered: "answered", no_answer: "no answer", busy: "busy", wrong_number: "wrong number", call_back: "asked to call back", interested: "interested", not_interested: "not interested" };
const QT: Record<string, string> = { DRAFT: "gray", SENT: "", ACCEPTED: "green", DECLINED: "red", INVOICED: "green", CANCELLED: "gray" };

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const [lead, staff, services, visits] = await Promise.all([
    db.lead.findUnique({ where: { id }, include: { owner: true, customer: true, activities: { include: { by: { select: { name: true } } }, orderBy: { at: "desc" } }, quotes: { orderBy: { createdAt: "desc" } } } }),
    db.user.findMany({ where: { role: { in: ["ADMIN", "DISPATCHER", "FINANCE"] }, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.service.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.leadActivity.findMany({ where: { leadId: id, kind: "visit" }, select: { body: true } }),
  ]);
  if (!lead) notFound();
  const toLocal = (d: Date | null) => (d ? new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 16) : "");
  return (
    <>
      <div className="top">
        <div><div className="muted small"><Link href="/admin/crm">CRM</Link> /</div><h1>{lead.title}</h1><p>{lead.company ? `${lead.company} · ` : ""}{lead.name} · from {lead.source} · created {day(lead.createdAt)}</p></div>
        <div className="row"><StageSelect id={lead.id} stage={lead.stage} /><QuoteFromLead leadId={lead.id} /><BookVisit lead={{ id: lead.id, name: lead.name, phone: lead.phone, email: lead.email, interest: lead.interest, stage: lead.stage, source: lead.source }} services={services.map((s) => ({ slug: s.slug, name: s.name, price: s.priceAed === null ? "price on request" : `AED ${Number(s.priceAed)}` }))} /></div>
      </div>
      <div className="split">
        <div className="col" style={{ gap: 18 }}>
          <div className="card">
            <h3>Activity <small>calls, messages, meetings and notes</small></h3>
            <LogActivity leadId={lead.id} nextAction={lead.nextAction} />
            <div className="tl" style={{ marginTop: 16 }}>
              {lead.activities.map((a) => (
                <div className="ev" key={a.id}>
                  <b>{ICON[a.kind] ?? "•"} {a.kind === "stage" ? a.body : KIND[a.kind] ?? a.kind}{a.outcome ? <span className="out">{OUTCOME[a.outcome] ?? a.outcome}</span> : null}</b>
                  {a.kind !== "stage" && <div style={{ whiteSpace: "pre-wrap" }}>{a.body}</div>}
                  {a.nextAt ? <div className="nx">⏰ Next follow-up · {dateTime(a.nextAt)}</div> : null}
                  <div className="when">{dateTime(a.at)} · {a.by?.name ?? (a.kind === "form" ? "Lead form" : "System")}</div>
                </div>
              ))}
            </div>
          </div>
          <EditLead id={lead.id} staff={staff} initial={{ title: lead.title, name: lead.name, company: lead.company ?? "", phone: lead.phone ?? "", email: lead.email ?? "", source: lead.source, interest: lead.interest ?? "", value: lead.value ? String(lead.value) : "", ownerId: lead.ownerId ?? "", nextAction: lead.nextAction ?? "", nextActionAt: toLocal(lead.nextActionAt), notes: lead.notes ?? "" }} />
        </div>
        <div className="col" style={{ gap: 18 }}>
          <div className="card">
            <h3>Contact</h3>
            <dl className="dl">
              <dt>Person</dt><dd>{lead.name}</dd>
              {lead.company && <><dt>Company</dt><dd>{lead.company}</dd></>}
              <dt>Phone</dt><dd>{lead.phone ? <a href={`tel:${lead.phone}`}>{lead.phone}</a> : "—"}{lead.phone && <> · <a href={`https://wa.me/${lead.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">WhatsApp ↗</a></>}</dd>
              <dt>Email</dt><dd>{lead.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : "—"}</dd>
              <dt>Interested in</dt><dd>{lead.interest ?? "—"}</dd>
              <dt>Expected value</dt><dd>{lead.value ? aed(lead.value.toString()) : "—"}</dd>
              <dt>Owner</dt><dd>{lead.owner?.name ?? "Unassigned"}</dd>
              <dt>Next step</dt><dd>{lead.nextActionAt ? `${lead.nextAction ?? "Follow up"} · ${dateTime(lead.nextActionAt)}` : "—"}</dd>
              <dt>Customer</dt><dd>{lead.customer ? <Link href={`/admin/customers?q=${encodeURIComponent(lead.customer.name)}`}>{lead.customer.name}</Link> : "Added automatically when the lead is Won or Lost (or when you create a quotation)"}</dd>
            </dl>
            {lead.notes && <p className="muted" style={{ whiteSpace: "pre-wrap", marginBottom: 0 }}>{lead.notes}</p>}
          </div>
          {lead.campaign || lead.adName || lead.formName || lead.answers ? (
            <div className="card">
              <h3>From the ad</h3>
              <dl className="dl">
                <dt>Source</dt><dd>{lead.source}</dd>
                {lead.campaign && <><dt>Campaign</dt><dd>{lead.campaign}</dd></>}
                {lead.adName && <><dt>Ad</dt><dd>{lead.adName}</dd></>}
                {lead.formName && <><dt>Form</dt><dd>{lead.formName}</dd></>}
                {lead.answers && typeof lead.answers === "object" ? Object.entries(lead.answers as Record<string, string>).map(([k, v]) => <Fragment key={k}><dt>{k.replace(/_/g, " ")}</dt><dd>{String(v)}</dd></Fragment>) : null}
              </dl>
            </div>
          ) : null}
          <VisitsCard codes={visits.map((v) => v.body.match(/RD-\d+/)?.[0]).filter(Boolean) as string[]} />
          <div className="card">
            <h3>Quotations</h3>
            {lead.quotes.map((q) => (
              <Link key={q.id} href={`/admin/quotations/${q.id}`} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                <span><b>{q.number}</b> <span className="muted small">{day(q.issueDate)}</span></span>
                <span className="row"><span className="mono">{aed(q.total.toString())}</span><span className={`tag ${QT[q.status]}`}>{q.status.toLowerCase()}</span></span>
              </Link>
            ))}
            {!lead.quotes.length && <div className="muted">No quotation yet.</div>}
          </div>
        </div>
      </div>
    </>
  );
}

async function VisitsCard({ codes }: { codes: string[] }) {
  const rows = codes.length ? await db.booking.findMany({ where: { code: { in: codes } }, include: { service: true, patient: true }, orderBy: { scheduledFor: "desc" } }) : [];
  return (
    <div className="card">
      <h3>Visits booked</h3>
      {rows.map((b) => (
        <Link key={b.id} href={`/admin/bookings/${b.id}`} className="row between" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
          <span><b>{b.code}</b> <span className="muted small">{b.service.name} · {b.patient.name}</span></span>
          <span className="muted small">{b.scheduledFor ? dateTime(b.scheduledFor) : "ASAP"} · {b.status.toLowerCase().replace("_", " ")}</span>
        </Link>
      ))}
      {!rows.length && <div className="muted">None yet — press <b>＋ Book visit</b> at the top.</div>}
    </div>
  );
}
