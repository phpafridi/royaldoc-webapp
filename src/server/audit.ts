import { db, type Tx } from "./db";
import type { Prisma } from "@/generated/prisma/client.ts";

export async function audit(
  actorId: string | null | undefined,
  action: string,
  entity: string,
  entityId?: string | null,
  meta?: Prisma.InputJsonValue,
  ip?: string | null,
  tx?: Tx,
) {
  await (tx ?? db).auditLog.create({ data: { actorId: actorId ?? null, action, entity, entityId: entityId ?? null, meta, ip: ip ?? null } });
}
