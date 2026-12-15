"use server";

import QRCode from "qrcode";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth, signOut, unstable_update } from "@/auth";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireUser } from "@/lib/session";
import { getSettings } from "@/lib/settings";
import { ForbiddenError, rootAdminId } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { checkSecondFactor, decryptSecret, encryptSecret } from "@/lib/totp";
import { generateBackupCodes, generateSecret, hashBackupCode, otpauthUrl, verifyTotp } from "@/lib/totp-core";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

function safeCallback(url: unknown): string {
  const s = typeof url === "string" ? url : "";
  return s.startsWith("/") && !s.startsWith("//") ? s : "/dashboard";
}

/* ───────────── Login step 2 ───────────── */

export async function verifySecondFactor(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  if (!session.user.mfaPending) redirect(safeCallback(form.get("callbackUrl")));
  const code = String(form.get("code") ?? "").trim().slice(0, 20);
  if (!code) return fail("Enter the 6-digit code from your authenticator app");
  const next = await unstable_update({ totpCode: code } as never);
  if (next?.user?.mfaPending !== false) return fail("That code didn't work. Check your phone's clock, or use a backup code. After 5 wrong codes you must wait 10 minutes.");
  await prisma.auditLog.create({ data: { actorId: session.user.id, action: "user.update", targetType: "user", targetId: session.user.id, details: { twoFactor: "login" } } }).catch(() => undefined);
  redirect(safeCallback(form.get("callbackUrl")));
}

export async function cancelSecondFactor() {
  await signOut({ redirect: false });
  redirect("/login");
}

/* ───────────── 2FA setup (account page) ───────────── */

export type TwoFactorSetup = { secret: string; qr: string; uri: string };

export async function startTwoFactorSetup(): Promise<ActionResult<TwoFactorSetup>> {
  return safe(async () => {
    const user = await requireUser();
    if (user.totpEnabled) return fail("Two-factor authentication is already on");
    const secret = generateSecret();
    await prisma.user.update({ where: { id: user.id }, data: { totpSecret: encryptSecret(secret), totpEnabled: false, totpBackupCodes: [] } });
    const s = await getSettings();
    const uri = otpauthUrl(secret, user.email, s.brandName);
    const qr = await QRCode.toDataURL(uri, { margin: 1, width: 220, color: { dark: "#0a0a0f", light: "#ffffff" } });
    return ok({ secret, qr, uri });
  });
}

export async function confirmTwoFactor(code: string): Promise<ActionResult<{ backupCodes: string[] }>> {
  return safe(async () => {
    const user = await requireUser();
    if (user.totpEnabled) return fail("Two-factor authentication is already on");
    if (!user.totpSecret) return fail("Start the setup again");
    if (verifyTotp(decryptSecret(user.totpSecret), code) === null) return fail("That code didn't match — make sure your phone's time is set automatically and try the newest code.");
    const backupCodes = generateBackupCodes();
    await prisma.user.update({ where: { id: user.id }, data: { totpEnabled: true, totpBackupCodes: backupCodes.map(hashBackupCode) } });
    await audit(user.id, "user.update", { type: "user", id: user.id }, { twoFactor: "enabled" });
    revalidatePath("/dashboard/account");
    return ok({ backupCodes }, "Two-factor authentication is on");
  });
}

export async function disableTwoFactor(code: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    if (!user.totpEnabled) return fail("Two-factor authentication is not on");
    if (!(await checkSecondFactor(user, code))) return fail("Enter a valid authenticator or backup code to turn 2FA off");
    await prisma.user.update({ where: { id: user.id }, data: { totpEnabled: false, totpSecret: null, totpBackupCodes: [] } });
    await audit(user.id, "user.update", { type: "user", id: user.id }, { twoFactor: "disabled" });
    revalidatePath("/dashboard/account");
    return ok(undefined, "Two-factor authentication is off");
  });
}

export async function regenerateBackupCodes(code: string): Promise<ActionResult<{ backupCodes: string[] }>> {
  return safe(async () => {
    const user = await requireUser();
    if (!(await checkSecondFactor(user, code))) return fail("Enter a valid authenticator code first");
    const backupCodes = generateBackupCodes();
    await prisma.user.update({ where: { id: user.id }, data: { totpBackupCodes: backupCodes.map(hashBackupCode) } });
    return ok({ backupCodes }, "New backup codes created — the old ones no longer work");
  });
}

/* ───────────── Sessions ───────────── */

export async function revokeSession(sessionId: string): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const res = await prisma.userSession.updateMany({ where: { id: sessionId, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!res.count) return fail("Session not found");
    revalidatePath("/dashboard/account");
    return ok(undefined, "Signed out that device");
  });
}

export async function revokeOtherSessions(): Promise<ActionResult> {
  return safe(async () => {
    const user = await requireUser();
    const session = await auth();
    const res = await prisma.userSession.updateMany({ where: { userId: user.id, revokedAt: null, ...(session?.user?.sid ? { id: { not: session.user.sid } } : {}) }, data: { revokedAt: new Date() } });
    revalidatePath("/dashboard/account");
    return ok(undefined, `Signed out ${res.count} other session(s)`);
  });
}

/* ───────────── Admin ───────────── */

async function assertNotRootUnlessSelf(callerId: string, targetId: string) {
  if (callerId !== targetId && targetId === (await rootAdminId())) throw new ForbiddenError("403 Forbidden: the Owner account cannot be targeted");
}

export async function adminResetTwoFactor(userId: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    await assertNotRootUnlessSelf(admin.id, userId);
    await prisma.user.update({ where: { id: userId }, data: { totpEnabled: false, totpSecret: null, totpBackupCodes: [] } });
    await prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(admin.id, "user.update", { type: "user", id: userId }, { twoFactor: "reset by admin", sessions: "revoked" });
    revalidatePath("/admin/users");
    return ok(undefined, "2FA removed and all sessions signed out");
  });
}

export async function adminRevokeSessions(userId: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    await assertNotRootUnlessSelf(admin.id, userId);
    const res = await prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(admin.id, "user.update", { type: "user", id: userId }, { sessions: `revoked ${res.count}` });
    return ok(undefined, `Signed out ${res.count} session(s)`);
  });
}
