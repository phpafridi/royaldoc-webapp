import { route } from "@/server/http";
import { searchPlaces } from "@/server/geo";

/** Place search for the map pickers (signed-in users only, so this isn't an open proxy). */
export const GET = route(async ({ req }) => {
  const u = new URL(req.url);
  return { places: await searchPlaces(u.searchParams.get("q") ?? "", u.searchParams.get("lang")) };
});
