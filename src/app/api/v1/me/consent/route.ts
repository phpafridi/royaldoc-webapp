import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { acceptConsent } from "@/server/services/account";

export const POST = route(async ({ req, user, ip }) => acceptConsent(user!, (await body(req, V.consent)).version, ip));
