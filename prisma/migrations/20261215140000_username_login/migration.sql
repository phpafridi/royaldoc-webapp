-- App accounts sign in with username + password (phone one-time codes switched off for now).
ALTER TABLE "User" ADD COLUMN "username" TEXT;

CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
