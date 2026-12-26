"use server";

import { attachReferral } from "@/lib/referrals";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { z } from "zod";
import { auth, signIn, signOut } from "@/auth";
import { cookies, headers } from "next/headers";
import { clientIp } from "@/lib/client-ip";
import { getLocale, t, type Lang } from "@/lib/i18n";
import { checkAuthThrottle, reserveAuthAttempt, throttleMessage, type AuthReservation, type AuthScope } from "@/lib/auth-throttle";
import { sessionCookieClears } from "@/lib/session-cookies";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { notifyDiscord } from "@/lib/discord";
import { sendMail } from "@/lib/mail";
import { createResetLink, hashToken } from "@/lib/reset";
import { requireUser } from "@/lib/session";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { isReservedAccountEmail } from "@/lib/account-deletion";

const passwordSchema = (lang: Lang) => z.string({ invalid_type_error: t(lang, "err.auth.invalidInput"), required_error: t(lang, "err.auth.invalidInput") }).min(8, t(lang, "err.auth.pwShort")).max(128, t(lang, "err.auth.pwLong"));

/** Throttle identity for this request: the (spoofable) client IP plus the normalised email, so rotating headers can't dodge the email limit. */
async function throttleIds(email?: string): Promise<{ ip: string; email: string }> {
  let ip: string | null = null;
  try {
    ip = clientIp(await headers());
  } catch {
    ip = null;
  }
  return { ip: ip ?? "unknown", email: (email ?? "").trim().toLowerCase() };
}

/** Books one attempt up front. A blocked key returns the localized "too many attempts" failure; otherwise the reservation to release on success. */
async function reserve(scope: AuthScope, ids: { ip: string; email: string }): Promise<{ blocked: ActionResult; attempt?: undefined } | { blocked?: undefined; attempt: AuthReservation }> {
  const attempt = reserveAuthAttempt(scope, ids);
  return attempt.blocked ? { blocked: fail(throttleMessage(await getLocale(), attempt.retryAfterSec)) } : { attempt };
}

function safeCallback(url: unknown): string {
  const s = typeof url === "string" ? url : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/dashboard";
}

export async function loginWithCredentials(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const email = String(form.get("email") ?? "").toLowerCase().trim();
  const callback = safeCallback(form.get("callbackUrl"));
  const lang = await getLocale();
  try {
    await signIn("credentials", { email, password: String(form.get("password") ?? ""), redirect: false });
  } catch (err) {
    if (err instanceof AuthError) {
      if ((err as AuthError & { code?: string }).code === "suspended") return fail(t(lang, "err.suspended"));
      if ((err as AuthError & { code?: string }).code === "rate_limited") {
        const { retryAfterSec } = checkAuthThrottle("login", await throttleIds(email));
        return fail(throttleMessage(lang, retryAfterSec || 900));
      }
      return fail(t(lang, "err.auth.invalid"));
    }
    throw err;
  }
  // Password accepted. Accounts with 2FA go to the code step (the session stays locked until it passes).
  const u = await prisma.user.findUnique({ where: { email }, select: { totpEnabled: true } });
  redirect(u?.totpEnabled ? `/verify-2fa?callbackUrl=${encodeURIComponent(callback)}` : callback);
}

export async function loginWithProvider(form: FormData) {
  const provider = String(form.get("provider"));
  if (provider !== "google" && provider !== "apple" && provider !== "discord") return;
  await signIn(provider, { redirectTo: safeCallback(form.get("callbackUrl")) });
}

/**
 * Signs out for real and lands on the login page: the session row is revoked (a copied token stops working), Auth.js clears
 * its cookie, and any session cookie left over (plain, __Secure- or chunked) is expired with the same path / flags so
 * middleware never sees a half-signed-out state.
 */
export async function logout() {
  const session = await auth().catch(() => null);
  const sid = session?.user?.sid;
  if (sid) await prisma.userSession.updateMany({ where: { id: sid, revokedAt: null }, data: { revokedAt: new Date() } }).catch(() => undefined);
  await signOut({ redirect: false }).catch(() => undefined);
  const jar = await cookies();
  for (const c of sessionCookieClears(jar.getAll().map((x) => x.name))) jar.set(c.name, c.value, c.options);
  redirect("/login");
}

const registerSchema = (lang: Lang) =>
  z.object({
    name: z.string({ invalid_type_error: t(lang, "err.auth.invalidInput"), required_error: t(lang, "err.auth.invalidInput") }).trim().min(2, t(lang, "err.auth.nameShort")).max(60, t(lang, "err.auth.nameLong")),
    email: z.string({ invalid_type_error: t(lang, "err.auth.invalidInput"), required_error: t(lang, "err.auth.invalidInput") }).trim().toLowerCase().email(t(lang, "err.auth.emailShort")),
    password: passwordSchema(lang),
    discord: z.string().trim().max(40, t(lang, "err.auth.discordLong")).optional(),
  });

export async function register(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const ids = await throttleIds(String(form.get("email") ?? ""));
  const reserved = await reserve("register", ids);
  if (reserved.blocked) return reserved.blocked;
  const lang = await getLocale();
  const parsed = registerSchema(lang).safeParse({
    name: form.get("name"),
    email: form.get("email"),
    password: form.get("password"),
    discord: form.get("discord") || undefined,
  });
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  if (form.get("password") !== form.get("confirm")) return fail(t(lang, "err.passwords"));
  const { name, email, password, discord } = parsed.data;
  if (isReservedAccountEmail(email)) return fail(t(lang, "err.auth.emailShort"));
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) return fail(t(lang, "err.auth.exists"));
  reserved.attempt.release(); // valid, unused email: not a failed attempt
  const user = await prisma.user.create({
    data: { name, email, discordUsername: discord, passwordHash: await bcrypt.hash(password, 12) },
  });
  await audit(user.id, "user.register", { type: "user", id: user.id }, { via: "email" });
  await attachReferral(user.id);
  void notifyDiscord("signup", "🆕 New signup", `**${name}** registered with email`, [
    { name: "Email", value: email, inline: true },
    { name: "Discord", value: discord || "-", inline: true },
  ]);
  try {
    await signIn("credentials", { email, password, redirect: false });
  } catch (err) {
    if (err instanceof AuthError) return ok(undefined, t(lang, "msg.auth.created"));
    throw err;
  }
  redirect("/dashboard"); // relative: stays on the host the visitor used
}

export async function requestPasswordReset(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const ids = await throttleIds(email);
  const reserved = await reserve("reset-request", ids);
  if (reserved.blocked) return reserved.blocked; // every request stays counted, so the form can't be used to flood an inbox
  const lang = await getLocale();
  if (!z.string().email().safeParse(email).success) return fail(t(lang, "err.auth.emailDot"));
  try {
    const user = await prisma.user.findUnique({ where: { email } });
    // Always respond the same way so the form can't be used to enumerate accounts.
    if (user && user.status === "ACTIVE") {
      const link = await createResetLink(user.id);
      const mail = await sendMail(email, "Reset your password", `Hi ${user.name ?? ""},\n\nReset your password using this link (valid for 1 hour):\n${link}\n\nIf you didn't request this, ignore this email.`);
      await audit(user.id, "user.password_reset_link", { type: "user", id: user.id }, { via: "self-service", emailed: mail.delivered });
      // Known trade-off: an SMTP failure is reported only for accounts that exist and are active, so the outage message can hint at an account.
      if (mail.error) return fail(t(lang, "err.auth.mailRetry"));
    }
  } catch (err) {
    console.error("[auth] password reset request failed", err);
    return fail(t(lang, "err.auth.mailRetry"));
  }
  return ok(undefined, t(lang, "msg.auth.resetSent"));
}

export async function resetPassword(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const ids = await throttleIds();
  const reserved = await reserve("reset-submit", ids);
  if (reserved.blocked) return reserved.blocked;
  const lang = await getLocale();
  const token = String(form.get("token") ?? "");
  const parsed = passwordSchema(lang).safeParse(form.get("password"));
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  if (form.get("password") !== form.get("confirm")) return fail(t(lang, "err.passwords"));
  try {
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!record || record.usedAt || record.expiresAt < new Date()) return fail(t(lang, "err.auth.resetInvalid"));
    const passwordHash = await bcrypt.hash(parsed.data, 12);
    // Claim the single-use token atomically: two submissions of the same link can't both reset the password.
    const claimed = await prisma.$transaction(async (tx) => {
      const claim = await tx.passwordResetToken.updateMany({ where: { id: record.id, usedAt: null }, data: { usedAt: new Date() } });
      if (claim.count !== 1) return false;
      await tx.user.update({ where: { id: record.userId }, data: { passwordHash } });
      return true;
    });
    if (!claimed) return fail(t(lang, "err.auth.resetInvalid"));
    await audit(record.userId, "user.password_reset", { type: "user", id: record.userId }, { via: "reset-link" });
  } catch (err) {
    console.error("[auth] password reset failed", err);
    return fail(t(lang, "err.auth.resetFailed"));
  }
  reserved.attempt.release();
  return ok(undefined, t(lang, "msg.auth.pwUpdated"));
}

export async function updateProfile(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const name = String(form.get("name") ?? "").trim();
    const discord = String(form.get("discord") ?? "").trim();
    const image = String(form.get("image") ?? "").trim();
    if (name.length < 2) return fail("Name is too short");
    await prisma.user.update({ where: { id: user.id }, data: { name, discordUsername: discord || null, image: image || null } });
    await audit(user.id, "user.update", { type: "user", id: user.id }, { name, discord, self: true });
    return ok(undefined, "Profile saved");
  });
}

export async function changePassword(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const current = String(form.get("current") ?? "");
    const lang = await getLocale();
    const parsed = passwordSchema(lang).safeParse(form.get("password"));
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    if (form.get("password") !== form.get("confirm")) return fail(t(lang, "err.passwords"));
    if (user.passwordHash && !(await bcrypt.compare(current, user.passwordHash))) return fail(t(lang, "err.auth.pwWrong"));
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(parsed.data, 12) } });
    await audit(user.id, "user.password_reset", { type: "user", id: user.id }, { via: "account-settings" });
    return ok(undefined, user.passwordHash ? "Password changed" : "Password set, you can now also sign in with email.");
  });
}
