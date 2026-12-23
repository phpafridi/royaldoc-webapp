import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { transition } from "@/server/services/bookings";

/** Clinician app: accept · decline · en_route · arrived · start · complete */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => transition(user!, params.id, (await body(req, V.statusAction)).action, ip));
