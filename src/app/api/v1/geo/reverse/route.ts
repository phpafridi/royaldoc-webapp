import { route } from "@/server/http";
import { reversePlace } from "@/server/geo";

/** Street / area / city for a pin. */
export const GET = route(async ({ req }) => {
  const u = new URL(req.url);
  return reversePlace(Number(u.searchParams.get("lat")), Number(u.searchParams.get("lng")), u.searchParams.get("lang"));
});
