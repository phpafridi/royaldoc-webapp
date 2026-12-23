import "dotenv/config";
import { defineConfig } from "prisma/config";

// Read DATABASE_URL directly (works with every Prisma 7 release; the `env()` helper isn't in all of them).
// `prisma generate` / `next build` don't need it; migrate and seed do.
const url = process.env.DATABASE_URL ?? "";
if (!url && !process.argv.includes("generate")) console.warn("⚠ DATABASE_URL is not set — add it to platform/.env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: { url },
});
