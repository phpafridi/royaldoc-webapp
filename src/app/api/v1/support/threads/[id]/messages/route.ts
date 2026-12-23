import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { postMessage } from "@/server/services/support";

export const POST = route<{ id: string }>(async ({ req, params, user }) => postMessage(user!, params.id, (await body(req, V.message)).body));
