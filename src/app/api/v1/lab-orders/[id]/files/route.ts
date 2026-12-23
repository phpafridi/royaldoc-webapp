import { z } from "zod";
import { route, body } from "@/server/http";
import { uploadLabFile } from "@/server/services/labFiles";

const upload = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.string().trim().max(60),
  data: z.string().min(1).max(14_500_000), // base64 of up to 10 MB
});

/** Lab staff attach the lab's own report (PDF or photo) to the order. */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => uploadLabFile(user!, params.id, await body(req, upload), ip));
