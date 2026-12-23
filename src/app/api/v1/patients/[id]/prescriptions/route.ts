import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { listPrescriptions } from "@/server/services/prescriptions";

export const GET = route<{ id: string }>(async ({ params, user }) => listPrescriptions(user!, params.id));
