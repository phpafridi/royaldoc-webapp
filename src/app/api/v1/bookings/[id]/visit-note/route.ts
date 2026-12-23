import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { saveVisitNote } from "@/server/services/visits";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => saveVisitNote(user!, params.id, await body(req, V.visitNote), ip));
