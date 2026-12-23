-- Blocked network addresses (automatic on attacks, or added by an admin on the Security page).
CREATE TABLE "IpBlock" (
    "id" TEXT NOT NULL,
    "ip" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "until" TIMESTAMP(3),
    "byId" TEXT,
    "liftedAt" TIMESTAMP(3),
    "liftedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IpBlock_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "IpBlock_ip_idx" ON "IpBlock"("ip");
