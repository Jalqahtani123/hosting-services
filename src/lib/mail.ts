import "server-only";
import nodemailer from "nodemailer";

type Env = Record<string, string | undefined>;

/** Env values come from .env files and compose files: trim whitespace and one pair of stray quotes. */
export function cleanEnv(v: string | undefined): string {
  let s = (v ?? "").trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) s = s.slice(1, -1).trim();
  return s;
}

export type SmtpSettings = {
  host: string;
  port: number;
  secure: boolean;
  /** Only present when BOTH user and password are set, otherwise nodemailer would fail with `Missing credentials for "PLAIN"`. */
  auth?: { user: string; pass: string };
  from: string;
};

/** Read at call time (never at build time). SMTP_PASS is the documented name, SMTP_PASSWORD still works. Null = SMTP not configured. */
export function smtpSettings(env: Env = process.env): SmtpSettings | null {
  const host = cleanEnv(env.SMTP_HOST);
  if (!host) return null;
  // A port must be a whole TCP port (1-65535); anything else (blank, "abc", 1.5, -1, 70000) falls back to the submission port.
  const portNum = Number(cleanEnv(env.SMTP_PORT));
  const port = Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535 ? portNum : 587;
  const user = cleanEnv(env.SMTP_USER);
  const pass = cleanEnv(env.SMTP_PASS) || cleanEnv(env.SMTP_PASSWORD);
  const secureEnv = cleanEnv(env.SMTP_SECURE).toLowerCase();
  // A plain address ("me@gmail.com") is valid, "Name <me@gmail.com>" too.
  const from = cleanEnv(env.SMTP_FROM) || user || "noreply@localhost";
  return { host, port, secure: secureEnv ? secureEnv === "true" : port === 465, ...(user && pass ? { auth: { user, pass } } : {}), from };
}

/** Sends mail through SMTP when configured; otherwise logs the message. Never throws: callers get `delivered` and a short `error`. */
export async function sendMail(to: string, subject: string, text: string): Promise<{ delivered: boolean; error?: string }> {
  const smtp = smtpSettings();
  if (!smtp) {
    console.info(`[mail] SMTP not configured, message for ${to}\nSubject: ${subject}\n${text}`);
    return { delivered: false };
  }
  try {
    // Bounded timeouts: a blackholed SMTP host must fail the request in seconds, not hold a server action for nodemailer's default minutes.
    const transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
      ...(smtp.auth ? { auth: smtp.auth } : {}),
    });
    await transport.sendMail({ from: smtp.from, to, subject, text });
    return { delivered: true };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    console.error(`[mail] delivery to ${to} failed${code ? ` (${code})` : ""}:`, (err as Error)?.message ?? err);
    return { delivered: false, error: code ?? "SEND_FAILED" };
  }
}
