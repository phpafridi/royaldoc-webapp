import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { listThreads, startThread } from "@/server/services/support";

export const GET = route(async ({ req, user }) => listThreads(user!, (query(req).get("status") as "OPEN" | "CLOSED" | null) ?? undefined));
export const POST = route(async ({ req, user }) => startThread(user!, await body(req, V.threadStart)));
