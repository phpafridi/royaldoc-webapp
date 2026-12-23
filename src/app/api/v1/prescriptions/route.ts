import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { issuePrescription } from "@/server/services/prescriptions";

/** Prescribe outside a visit (e.g. after reviewing lab results). */
export const POST = route(async ({ req, user, ip }) => issuePrescription(user!, await body(req, V.prescriptionStandalone), ip));
