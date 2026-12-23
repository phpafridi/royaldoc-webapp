import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { toJson } from "@/server/serialize";
import { LiveBadge } from "../../_components/Live";
import { SupportInbox, type ThreadJson } from "./SupportInbox";

export default async function Support({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  await requireStaff(["ADMIN", "DISPATCHER"]);
  const threads = await db.supportThread.findMany({
    include: { user: { select: { id: true, name: true, phone: true, role: true } }, messages: { orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: [{ status: "asc" }, { lastMessageAt: "desc" }],
    take: 100,
  });
  return (
    <>
      <div className="top"><div><h1>Support chat</h1><p>Messages from patients and clinicians · replies arrive in their app instantly</p></div><LiveBadge /></div>
      <SupportInbox threads={toJson(threads) as ThreadJson[]} initial={(await searchParams).t ?? null} />
    </>
  );
}
