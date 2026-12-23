import type { Prisma } from "@/generated/prisma/client.ts";
import { db, type Tx } from "../db";
import { emit, EV, room } from "../realtime";

type Ev = { id: string; bookingId: string };
const bags = new WeakMap<object, Ev[]>();
const afterCommit = new WeakMap<object, (() => void)[]>();

/**
 * Runs `fn` in a transaction. Timeline events and `onCommit` callbacks registered inside
 * are emitted only after the transaction commits — a rolled-back change never reaches clients.
 */
export async function txn<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const events: Ev[] = [];
  const callbacks: (() => void)[] = [];
  const result = await db.$transaction(
    async (tx) => {
      bags.set(tx, events);
      afterCommit.set(tx, callbacks);
      return fn(tx);
    },
    { timeout: 15000 },
  );
  for (const ev of events) emit([room.booking(ev.bookingId), room.ops], EV.bookingEvent, ev);
  for (const cb of callbacks) {
    try {
      cb();
    } catch (e) {
      console.error("[txn] after-commit callback failed", e);
    }
  }
  return result;
}

export function onCommit(tx: Tx, cb: () => void) {
  const list = afterCommit.get(tx);
  if (list) list.push(cb);
  else cb();
}

/** Append to a booking's timeline (shown in the patient app, clinician app and management app). */
export async function addEvent(
  tx: Tx,
  bookingId: string,
  type: string,
  message: string,
  actorId?: string | null,
  data?: Prisma.InputJsonValue,
) {
  const ev = await tx.bookingEvent.create({ data: { bookingId, type, message, actorId: actorId ?? null, data } });
  bags.get(tx)?.push(ev);
  return ev;
}

export async function listEvents(bookingId: string) {
  return db.bookingEvent.findMany({
    where: { bookingId },
    orderBy: { createdAt: "asc" },
    include: { actor: { select: { id: true, name: true, role: true } } },
  });
}
