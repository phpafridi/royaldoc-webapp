import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { CONSENT_VERSION, LEGAL } from "@/server/legal";

export const GET = route(async ({ req }) => ({ version: CONSENT_VERSION, ...LEGAL[query(req).get("lang") === "ar" ? "ar" : "en"] }), { auth: false });
