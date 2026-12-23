import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { getThread } from "@/server/services/support";

export const GET = route<{ id: string }>(async ({ params, user }) => getThread(user!, params.id));
