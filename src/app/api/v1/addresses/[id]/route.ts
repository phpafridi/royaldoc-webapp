import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { deleteAddress, updateAddress } from "@/server/services/profile";

/** Edit an address (e.g. move the map pin to the exact door). */
export const PATCH = route<{ id: string }>(async ({ req, params, user }) => updateAddress(user!, params.id, await body(req, V.addressPatch)));
export const DELETE = route<{ id: string }>(async ({ params, user }) => deleteAddress(user!, params.id));
