import "server-only";
import nodemailer from "nodemailer";

/** Sends mail through SMTP when configured; otherwise logs the message to the container output. */
export async function sendMail(to: string, subject: string, text: string): Promise<{ delivered: boolean }> {
  const host = process.env.SMTP_HOST;
  if (!host) {
    console.info(`[mail] SMTP not configured — message for ${to}\nSubject: ${subject}\n${text}`);
    return { delivered: false };
  }
  const transport = nodemailer.createTransport({
    host,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
  });
  await transport.sendMail({ from: process.env.SMTP_FROM ?? process.env.SMTP_USER ?? "noreply@localhost", to, subject, text });
  return { delivered: true };
}

/** Base URL for links in emails / notices: the configured public URL, else the requesting host (never localhost). */
export { linkBase as appUrl } from "./request-origin";
