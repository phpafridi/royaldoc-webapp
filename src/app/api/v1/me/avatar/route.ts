import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { removeAvatar, saveAvatar } from "@/server/avatars";
import { meViewAsync } from "@/server/services/profile";
import { audit } from "@/server/audit";

/** Upload my profile picture: { image: "<base64 JPG/PNG/WebP>" } (max 3 MB). */
export const PUT = route(async ({ req, user, ip }) => {
  const b = await body(req, V.avatar);
  const u = await saveAvatar(user!.id, b.image);
  await audit(user!.id, "avatar_update", "User", user!.id, {}, ip);
  return meViewAsync(u);
});

export const DELETE = route(async ({ user }) => meViewAsync(await removeAvatar(user!.id)));
