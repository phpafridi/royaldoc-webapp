import type { Tx } from "./db";
import { env } from "./env";

/** Atomic sequence (row-locked upsert). */
export async function nextNumber(tx: Tx, key: string, start: number): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("key", "value") VALUES (${key}, ${start})
    ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1
    RETURNING "value"`;
  return Number(rows[0].value);
}

export async function nextBookingNumber(tx: Tx) {
  return nextNumber(tx, "booking", env.bookingCodeStart);
}
