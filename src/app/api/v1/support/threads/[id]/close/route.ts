import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { closeThread } from "@/server/services/support";

export const POST = route<{ id: string }>(async ({ params, user }) => closeThread(user!, params.id));
