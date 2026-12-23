Normally `npx prisma migrate deploy` applies migrations. If your network blocks Prisma's engine
download (binaries.prisma.sh), apply the SQL directly instead:

    psql "$DATABASE_URL" -f prisma/migrations/20261208000000_init/migration.sql

and generate the client with `PRISMA_SCHEMA_ENGINE_BINARY=/bin/true npx prisma generate`.
Once the engine can be downloaded, record the migration as applied so `migrate deploy` skips it:

    npx prisma migrate resolve --applied 20261208000000_init
