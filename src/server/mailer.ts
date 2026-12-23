import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import { captureError } from "./monitor";
import { S } from "./settings";

type Mail = { to: string; subject: string; text: string; html?: string; attachments?: { filename: string; content: Buffer; contentType?: string }[] };

let transport: Transporter | null = null;
let transportUrl = "";

/**
 * Sends email through SMTP_URL (e.g. Amazon SES, Microsoft 365, Mailgun SMTP).
 * Without SMTP_URL (development) the message is written to .outbox/ so it can be inspected.
 */
export async function sendMail(m: Mail): Promise<{ delivered: boolean; file?: string }> {
  try {
    const { smtpUrl, mailFrom } = S();
    if (smtpUrl) {
      if (!transport || transportUrl !== smtpUrl) {
        transport = nodemailer.createTransport(smtpUrl);
        transportUrl = smtpUrl;
      }
      await transport.sendMail({ from: mailFrom, ...m });
      return { delivered: true };
    }
    const dir = path.join(process.cwd(), ".outbox");
    await mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const file = path.join(dir, `${stamp}-${m.to.replace(/[^a-z0-9@.]/gi, "_")}.txt`);
    await writeFile(file, `To: ${m.to}\nSubject: ${m.subject}\nAttachments: ${(m.attachments ?? []).map((a) => a.filename).join(", ") || "none"}\n\n${m.text}\n`);
    for (const a of m.attachments ?? []) await writeFile(`${file}.${a.filename}`, a.content);
    console.log(`[mail] (dev outbox) ${m.subject} → ${m.to}`);
    return { delivered: false, file };
  } catch (e) {
    await captureError(e, { where: "sendMail", to: m.to, subject: m.subject });
    return { delivered: false };
  }
}
