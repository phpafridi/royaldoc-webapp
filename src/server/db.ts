import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client.ts";
import { env } from "./env";

// One client per process. Next.js route bundles and server.ts both import this,
// so the instance is kept on globalThis.
const g = globalThis as unknown as { __rdPrisma?: PrismaClient };

export const db: PrismaClient =
  g.__rdPrisma ?? new PrismaClient({ adapter: new PrismaPg({ connectionString: env.databaseUrl }) });

g.__rdPrisma = db;

export type Db = PrismaClient;
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
