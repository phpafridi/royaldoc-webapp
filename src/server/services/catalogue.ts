import type { AuthUser } from "../auth";
import { db } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { audit } from "../audit";
import { emit, EV, room } from "../realtime";

type ServiceInput = {
  name: string; nameAr?: string | null; description?: string | null; descriptionAr?: string | null;
  category: string; priceAed: number | null; durationMin: number; clinicianType: "DOCTOR" | "NURSE" | "PHYSIO" | "LAB_TECH"; active: boolean; sortOrder?: number;
};
type ComponentInput = { id?: string; name: string; unit?: string | null; refLow?: number | null; refHigh?: number | null; refText?: string | null; qualitative: boolean };
type LabTestInput = {
  code: string; name: string; nameAr?: string | null; description?: string | null; sampleType: string;
  priceAed: number; turnaroundHours: number; active: boolean; components: ComponentInput[];
};

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "service";
const blank = (v?: string | null) => (v && v.trim() ? v.trim() : null);

function checkRanges(c: ComponentInput) {
  if (c.refLow != null && c.refHigh != null && c.refLow > c.refHigh) throw badRequest(`${c.name}: the low limit is above the high limit`);
}

export async function createService(u: AuthUser, i: ServiceInput) {
  let slug = slugify(i.name);
  for (let n = 2; await db.service.findUnique({ where: { slug } }); n++) slug = `${slugify(i.name)}-${n}`;
  const max = await db.service.aggregate({ _max: { sortOrder: true } });
  const s = await db.service.create({
    data: {
      slug, name: i.name.trim(), nameAr: blank(i.nameAr), description: blank(i.description), descriptionAr: blank(i.descriptionAr),
      category: i.category.trim(), priceAed: i.priceAed, durationMin: i.durationMin, clinicianType: i.clinicianType, active: i.active,
      sortOrder: i.sortOrder ?? (max._max.sortOrder ?? 0) + 1,
    },
  });
  await audit(u.id, "create", "Service", s.id, { name: s.name, price: i.priceAed });
  emit(room.ops, EV.kpi, { reason: "catalogue" });
  return s;
}

export async function updateService(u: AuthUser, id: string, i: Partial<ServiceInput>) {
  const before = await db.service.findUnique({ where: { id } });
  if (!before) throw notFound("Service");
  const s = await db.service.update({
    where: { id },
    data: {
      ...(i.name !== undefined ? { name: i.name.trim() } : {}),
      ...(i.nameAr !== undefined ? { nameAr: blank(i.nameAr) } : {}),
      ...(i.description !== undefined ? { description: blank(i.description) } : {}),
      ...(i.descriptionAr !== undefined ? { descriptionAr: blank(i.descriptionAr) } : {}),
      ...(i.category !== undefined ? { category: i.category.trim() } : {}),
      ...(i.priceAed !== undefined ? { priceAed: i.priceAed } : {}),
      ...(i.durationMin !== undefined ? { durationMin: i.durationMin } : {}),
      ...(i.clinicianType !== undefined ? { clinicianType: i.clinicianType } : {}),
      ...(i.active !== undefined ? { active: i.active } : {}),
      ...(i.sortOrder !== undefined ? { sortOrder: i.sortOrder } : {}),
    },
  });
  await audit(u.id, "update", "Service", id, { fields: Object.keys(i), priceFrom: before.priceAed === null ? null : Number(before.priceAed), priceTo: s.priceAed === null ? null : Number(s.priceAed) });
  return s;
}

/** Services with bookings are kept for the records — deactivate them instead. */
export async function deleteService(u: AuthUser, id: string) {
  const used = await db.booking.count({ where: { serviceId: id } });
  if (used) throw conflict(`This service has ${used} booking(s), so it can't be deleted. Switch it off instead.`);
  const s = await db.service.delete({ where: { id } }).catch(() => null);
  if (!s) throw notFound("Service");
  await audit(u.id, "delete", "Service", id, { name: s.name });
  return { ok: true };
}

export async function getLabTest(id: string) {
  const t = await db.labTest.findUnique({ where: { id }, include: { components: { orderBy: { sortOrder: "asc" } }, _count: { select: { orderItems: true } } } });
  if (!t) throw notFound("Lab test");
  return t;
}

export async function createLabTest(u: AuthUser, i: LabTestInput) {
  const code = i.code.trim().toUpperCase();
  if (await db.labTest.findUnique({ where: { code } })) throw conflict(`A test with code ${code} already exists`);
  i.components.forEach(checkRanges);
  const t = await db.labTest.create({
    data: {
      code, name: i.name.trim(), nameAr: blank(i.nameAr), description: blank(i.description), sampleType: i.sampleType.trim(),
      priceAed: i.priceAed, turnaroundHours: i.turnaroundHours, active: i.active,
      components: { create: i.components.map((c, k) => ({ name: c.name.trim(), unit: blank(c.unit), refLow: c.refLow ?? null, refHigh: c.refHigh ?? null, refText: blank(c.refText), qualitative: c.qualitative, sortOrder: k })) },
    },
  });
  await audit(u.id, "create", "LabTest", t.id, { code, price: i.priceAed, components: i.components.length });
  return getLabTest(t.id);
}

/**
 * Updates a test and its measured values. Values are matched by id: changed ones are updated, new
 * ones added, missing ones removed. Results already released keep their own copy of name, unit and range.
 */
export async function updateLabTest(u: AuthUser, id: string, i: LabTestInput) {
  const before = await getLabTest(id);
  const code = i.code.trim().toUpperCase();
  if (code !== before.code) {
    if (before._count.orderItems) throw conflict("The code can't change once the test has been ordered");
    if (await db.labTest.findUnique({ where: { code } })) throw conflict(`A test with code ${code} already exists`);
  }
  i.components.forEach(checkRanges);
  const keep = new Set(i.components.filter((c) => c.id).map((c) => c.id!));
  for (const c of i.components) if (c.id && !before.components.some((x) => x.id === c.id)) throw badRequest("Unknown value in this test");
  await db.$transaction(async (tx) => {
    await tx.labTest.update({
      where: { id },
      data: { code, name: i.name.trim(), nameAr: blank(i.nameAr), description: blank(i.description), sampleType: i.sampleType.trim(), priceAed: i.priceAed, turnaroundHours: i.turnaroundHours, active: i.active },
    });
    for (const old of before.components.filter((c) => !keep.has(c.id))) {
      await tx.labResultValue.updateMany({ where: { componentId: old.id }, data: { componentId: null } });
      await tx.labTestComponent.delete({ where: { id: old.id } });
    }
    for (const [k, c] of i.components.entries()) {
      const data = { name: c.name.trim(), unit: blank(c.unit), refLow: c.refLow ?? null, refHigh: c.refHigh ?? null, refText: blank(c.refText), qualitative: c.qualitative, sortOrder: k };
      if (c.id) await tx.labTestComponent.update({ where: { id: c.id }, data });
      else await tx.labTestComponent.create({ data: { ...data, testId: id } });
    }
  });
  await audit(u.id, "update", "LabTest", id, { code, priceFrom: Number(before.priceAed), priceTo: i.priceAed, components: i.components.length });
  return getLabTest(id);
}

export async function deleteLabTest(u: AuthUser, id: string) {
  const t = await getLabTest(id);
  if (t._count.orderItems) throw conflict(`This test was ordered ${t._count.orderItems} time(s), so it can't be deleted. Switch it off instead.`);
  await db.labTest.delete({ where: { id } });
  await audit(u.id, "delete", "LabTest", id, { code: t.code });
  return { ok: true };
}
