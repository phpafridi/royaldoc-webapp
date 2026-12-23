import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { reviewResults } from "@/server/services/labs";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => reviewResults(user!, params.id, (await body(req, V.labReview)).note, ip));
