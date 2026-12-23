import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { sendMail } from "@/server/mailer";
import { S } from "@/server/settings";

export const POST = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN"]);
  const { to } = await body(req, V.testEmail);
  const r = await sendMail({ to, subject: `Test email · ${S().company.name}`, text: "This is a test from the Royal Doctor management app. If you can read this, email is set up correctly." });
  return { delivered: r.delivered, note: r.delivered ? `Sent to ${to}` : S().smtpUrl ? "Sending failed — check the SMTP server in App errors" : "No SMTP server set — the email was saved to the .outbox folder on the server" };
});
