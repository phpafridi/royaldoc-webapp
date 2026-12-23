import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { enterResults } from "@/server/services/labs";

/** Lab staff: numeric values with units & reference ranges (flags computed). final=true releases to patient. */
export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => enterResults(user!, params.id, await body(req, V.labResults), ip));
