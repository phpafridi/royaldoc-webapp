-- Where a booking came from (app, phone, WhatsApp, website, walk-in) and a private link to follow it without the app
ALTER TABLE "Booking" ADD COLUMN "channel" TEXT;
ALTER TABLE "Booking" ADD COLUMN "publicToken" TEXT;
CREATE UNIQUE INDEX "Booking_publicToken_key" ON "Booking"("publicToken");
-- How exact the map point is: NULL/pin = dropped by hand, street = found from the typed address, area / emirate = approximate centre
ALTER TABLE "Address" ADD COLUMN "locationQuality" TEXT;
