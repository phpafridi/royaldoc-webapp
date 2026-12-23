import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { submitClaim } from "@/server/services/billing";

/** Claim this invoice with insurance (uses the patient's insurer / member no. unless given). */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => submitClaim(user!, params.id, await body(req, V.claim), ip));
