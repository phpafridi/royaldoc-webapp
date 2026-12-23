import { db } from "../db";
import { CLINIC_TZ_OFFSET_MIN } from "./prescriptions";

function todayStart() {
  const local = new Date(Date.now() + CLINIC_TZ_OFFSET_MIN * 60000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - CLINIC_TZ_OFFSET_MIN * 60000);
}

export async function dashboardKpis() {
  const since = todayStart();
  const weekAgo = new Date(since.getTime() - 6 * 86400000);
  const [bookingsToday, active, requested, onDuty, revenue, unpaid, labsPending, ratings, byService, completedToday, weekly] = await Promise.all([
    db.booking.count({ where: { createdAt: { gte: since } } }),
    db.booking.count({ where: { status: { in: ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } } }),
    db.booking.count({ where: { status: "REQUESTED" } }),
    db.clinicianProfile.count({ where: { onDuty: true } }),
    db.invoice.groupBy({ by: ["kind"], where: { status: "PAID", paidAt: { gte: since } }, _sum: { total: true } }),
    db.invoice.aggregate({ where: { status: "ISSUED" }, _sum: { total: true }, _count: true }),
    db.labOrder.count({ where: { status: { in: ["COLLECTED", "IN_LAB"] } } }),
    db.rating.aggregate({ _avg: { stars: true }, _count: true }),
    db.booking.groupBy({ by: ["serviceId"], where: { createdAt: { gte: weekAgo } }, _count: true }),
    db.booking.findMany({ where: { completedAt: { gte: since }, enRouteAt: { not: null }, arrivedAt: { not: null } }, select: { enRouteAt: true, arrivedAt: true } }),
    db.booking.findMany({ where: { createdAt: { gte: weekAgo } }, select: { createdAt: true } }),
  ]);
  const services = await db.service.findMany({ select: { id: true, name: true } });
  const visit = Number(revenue.find((r) => r.kind === "VISIT")?._sum.total ?? 0);
  const lab = Number(revenue.find((r) => r.kind === "LAB")?._sum.total ?? 0);
  const arrivals = completedToday.map((b) => (b.arrivedAt!.getTime() - b.enRouteAt!.getTime()) / 60000);
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = new Date(weekAgo.getTime() + i * 86400000);
    const end = new Date(start.getTime() + 86400000);
    return { day: new Date(start.getTime() + CLINIC_TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10), count: weekly.filter((w) => w.createdAt >= start && w.createdAt < end).length };
  });
  return {
    bookingsToday,
    activeVisits: active,
    awaitingDispatch: requested,
    cliniciansOnDuty: onDuty,
    revenueToday: { visit, lab, total: visit + lab },
    unpaid: { count: unpaid._count, total: Number(unpaid._sum.total ?? 0) },
    labsPending,
    rating: { avg: Math.round((ratings._avg.stars ?? 0) * 10) / 10, count: ratings._count },
    avgArrivalMin: arrivals.length ? Math.round(arrivals.reduce((a, b) => a + b, 0) / arrivals.length) : null,
    serviceMix: byService.map((s) => ({ name: services.find((x) => x.id === s.serviceId)?.name ?? "—", count: s._count })).sort((a, b) => b.count - a.count),
    last7Days: days,
  };
}
