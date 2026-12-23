import type { Server } from "socket.io";

/**
 * Real-time event names (server → clients). Shared with the admin web app and the mobile app.
 *
 * Rooms:
 *   user:<id>      every socket of one user
 *   role:<ROLE>    every socket of a role (ADMIN, DISPATCHER, FINANCE, LAB, CLINICIAN)
 *   ops            dispatch + admin (live operations)
 *   booking:<id>   anyone allowed to watch one booking (patient side, clinician, ops)
 */
export const EV = {
  bookingNew: "booking:new",
  bookingUpdated: "booking:updated",
  bookingEvent: "booking:event",
  jobOffer: "job:offer",
  location: "clinician:location",
  duty: "clinician:duty",
  invoiceUpdated: "invoice:updated",
  prescriptionIssued: "prescription:issued",
  labUpdated: "lab:updated",
  notification: "notification",
  kpi: "kpi:changed",
} as const;

const g = globalThis as unknown as { __rdIo?: Server };

export function setIo(io: Server) {
  g.__rdIo = io;
}
export function getIo(): Server | undefined {
  return g.__rdIo;
}

/** Emit to one or more rooms. Safe to call when no socket server is attached (scripts, tests). */
export function emit(rooms: string | string[], event: string, payload: unknown) {
  const io = g.__rdIo;
  if (!io) return;
  const list = (Array.isArray(rooms) ? rooms : [rooms]).filter(Boolean);
  if (!list.length) return;
  io.to(list).emit(event, payload);
}

export const room = {
  user: (id: string | null | undefined) => (id ? `user:${id}` : ""),
  role: (r: string) => `role:${r}`,
  booking: (id: string) => `booking:${id}`,
  ops: "ops",
};
