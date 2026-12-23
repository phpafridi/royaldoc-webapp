import { route } from "@/server/http";
import { signPurposeToken } from "@/server/auth";
import { S } from "@/server/settings";
import { assertFileAccess } from "@/server/services/labFiles";

/** A 10-minute link the app opens in the phone's PDF / image viewer (to view, save or share). */
export const POST = route<{ id: string; fileId: string }>(async ({ params, user }) => {
  await assertFileAccess(user!, params.id, params.fileId);
  const t = await signPurposeToken(`${params.fileId}:${user!.id}`, "lab_file", "10m");
  const path = `/api/v1/lab-orders/${params.id}/files/${params.fileId}?t=${encodeURIComponent(t)}`;
  return { path, url: `${S().appUrl}${path}`, expiresInSeconds: 600 };
});
