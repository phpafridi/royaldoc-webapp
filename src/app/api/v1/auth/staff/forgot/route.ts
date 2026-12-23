import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requestReset } from "@/server/services/staff";

export const POST = route(async ({ req, ip }) => requestReset((await body(req, V.forgot)).email, ip), { auth: false });
