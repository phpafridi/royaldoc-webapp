import { forgetActive, type AuthUser } from "../auth";
import { db } from "../db";
import { badRequest, conflict, forbidden } from "../errors";
import { audit } from "../audit";
import { CONSENT_VERSION } from "../legal";
import { emit, EV, room } from "../realtime";

export async function acceptConsent(u: AuthUser, version: string, ip?: string | null) {
  if (version !== CONSENT_VERSION) throw badRequest("Please accept the latest version");
  await db.user.update({ where: { id: u.id }, data: { consentVersion: version, consentAt: new Date() } });
  await audit(u.id, "consent", "User", u.id, { version }, ip);
  return { consentVersion: version };
}

export const consentRequired = (user: { role: string; consentVersion: string | null }) => user.role === "PATIENT" && user.consentVersion !== CONSENT_VERSION;

/**
 * In-app account deletion (App Store / Google Play requirement).
 * Removes the login and personal contact data; medical records and invoices are kept for the period
 * UAE law requires (min. 25 years) but are no longer reachable from this account.
 */
export async function deleteMyAccount(u: AuthUser, ip?: string | null) {
  if (u.role !== "PATIENT") throw forbidden("Staff and clinician accounts are closed by an administrator");
  const active = await db.booking.count({
    where: { status: { in: ["ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] }, OR: [{ bookedById: u.id }, { patient: { loginUserId: u.id } }] },
  });
  if (active) throw conflict("A visit is in progress. You can delete your account after it is completed.");
  const now = new Date();
  await db.$transaction(async (tx) => {
    // Open requests that no clinician has started are cancelled.
    const open = await tx.booking.findMany({ where: { bookedById: u.id, status: { in: ["REQUESTED", "ASSIGNED"] } }, select: { id: true, clinicianId: true } });
    for (const b of open) {
      await tx.booking.update({ where: { id: b.id }, data: { status: "CANCELLED", cancelledAt: now, cancelReason: "Account deleted" } });
      await tx.invoice.updateMany({ where: { bookingId: b.id, status: "ISSUED", payments: { none: { status: "SUCCEEDED" } } }, data: { status: "VOID" } });
    }
    await tx.device.deleteMany({ where: { userId: u.id } });
    await tx.notification.deleteMany({ where: { userId: u.id } });
    await tx.reminder.deleteMany({ where: { deviceUserId: u.id } });
    await tx.supportThread.deleteMany({ where: { userId: u.id } });
    await tx.address.deleteMany({ where: { userId: u.id, bookings: { none: {} } } });
    await tx.patient.updateMany({ where: { loginUserId: u.id }, data: { loginUserId: null, phone: null } });
    await tx.patient.updateMany({ where: { accountId: u.id }, data: { phone: null } });
    await tx.user.update({
      where: { id: u.id },
      data: { name: "Deleted user", username: null, passwordHash: null, phone: null, email: null, active: false, deletedAt: now, consentVersion: null },
    });
    await tx.auditLog.create({ data: { actorId: u.id, action: "delete_account", entity: "User", entityId: u.id, ip: ip ?? null, meta: { cancelledBookings: open.length } } });
  });
  forgetActive(u.id);
  emit(room.ops, EV.kpi, { reason: "account" });
  await audit(null, "account_deleted", "User", u.id);
  return { deleted: true };
}
