import { route } from "@/server/http";
import { collectCash } from "@/server/services/billing";

/** The visiting clinician confirms they collected the cash for this bill. */
export const POST = route<{ id: string }>(async ({ params, user, ip }) => collectCash(user!, params.id, ip));
