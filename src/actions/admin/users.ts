"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { Prisma, type Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { requireAnyPermission, rootAdminId, assertAssignableRole, ForbiddenError, normalizePermissions, type StaffPermissionSet } from "@/lib/rbac";
import { buildUserDetail, totalSpent as sumSpent, type UserDetailDTO } from "@/lib/user-dto";
import { parseStaffCreateInput, type StaffCreateInput } from "@/lib/staff-input";
import { staffServerFilter, validateServerAccessInput, normalizeServerAccess, type StaffServerAccess } from "@/lib/staff-server-access";
import { requestOrigin } from "@/lib/request-origin";
import { diffStaffAccess, isEmptyDiff } from "@/lib/staff-preview";
import { audit } from "@/lib/audit";
import { classifyDeletion, DELETION_DEFAULT_REASON } from "@/lib/deletion-request";
import { loadDeletionFacts, performAccountDeletion } from "@/lib/account-deletion-service";
import { InsufficientFundsError } from "@/lib/wallet";
import { applyAdminWalletChange, AdminWalletCeilingError, AdminWalletDuplicateError, DUPLICATE_MESSAGE } from "@/lib/admin-wallet";
import { serializableTx } from "@/lib/wallet-tx";
import { getSettings } from "@/lib/settings";
import { cleanNote, MAX_ADMIN_WALLET_MINOR, parseAmountMinor } from "@/lib/wallet-transfer";
import { createResetLink } from "@/lib/reset";
import { sendMail } from "@/lib/mail";
import { assertCanDeleteUser, normalizeDeletionReason } from "@/lib/account-deletion";
import { suspendServer } from "@/lib/servers";
import { formatMoney, toMinor } from "@/lib/money";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

export type UserDetail = UserDetailDTO;

export async function getUserDetail(userId: string): Promise<ActionResult<UserDetail>> {
  return safe(async () => {
    const { user: viewer, perms } = await requireAnyPermission("canViewCustomerEmail", "canViewWalletBalances");
    const isAdmin = viewer.role === "ADMIN";
    const u = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        accounts: { select: { provider: true } },
        servers: { where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, ...staffServerFilter(viewer) }, select: { id: true, name: true, status: true, ramGb: true } },
        walletTransactions: { orderBy: { createdAt: "desc" }, take: 100, include: { actor: { select: { name: true, email: true } } } },
      },
    });
    if (!u) return fail("User not found");
    const [activeSessions, spendRows, rootId] = await Promise.all([
      prisma.userSession.count({ where: { userId: u.id, revokedAt: null } }),
      prisma.walletTransaction.findMany({ where: { userId: u.id, type: { in: ["SERVER_PURCHASE", "RENEWAL", "UPGRADE"] }, amount: { lt: 0 } }, select: { type: true, amount: true } }),
      rootAdminId(),
    ]);
    return ok(
      buildUserDetail(
        {
          id: u.id, name: u.name, email: u.email, image: u.image, role: u.role, status: u.status, isActive: u.isActive,
          staffTitle: u.staffTitle, staffPermissions: u.staffPermissions, serverAccessMode: u.serverAccessMode, allowedServerIds: u.allowedServerIds, walletBalance: u.walletBalance,
          maxOrderAmount: u.maxOrderAmount, maxWalletCap: u.maxWalletCap, discordUsername: u.discordUsername,
          providers: [...new Set([...u.accounts.map((a) => a.provider), ...(u.passwordHash ? ["email"] : [])])],
          hasPassword: !!u.passwordHash, totpEnabled: u.totpEnabled, activeSessions, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt,
          totalSpent: sumSpent(spendRows), servers: u.servers,
          transactions: u.walletTransactions.map((t) => ({ id: t.id, type: t.type, amount: t.amount, balanceAfter: t.balanceAfter, note: t.note, createdAt: t.createdAt, actor: t.actor ? t.actor.name ?? (isAdmin ? t.actor.email : "Staff") : null })),
        },
        perms,
        isAdmin,
        rootId,
      ),
    );
  });
}

/** The root owner and any ADMIN account can never be changed through staff-management actions. */
async function assertNotAdminTarget(userId: string) {
  const [target, rootId] = await Promise.all([prisma.user.findUniqueOrThrow({ where: { id: userId } }), rootAdminId()]);
  if (target.role === "ADMIN" || target.id === rootId) throw new ForbiddenError("403 Forbidden: the Owner account cannot be changed here");
  return target;
}

/** ADMIN only. Same shared core as the Admin dashboard card: free, uncapped (absolute ceiling only), serializable, audited. */
export async function adminAdjustWallet(userId: string, amountMajor: number, direction: "credit" | "debit", note: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const amount = parseAmountMinor(typeof amountMajor === "number" ? Math.abs(amountMajor) : amountMajor, MAX_ADMIN_WALLET_MINOR);
    if (!amount.ok) return fail(amount.error);
    const reason = cleanNote(note);
    if (!reason) return fail("A reason note is required for wallet adjustments");
    const dir = direction === "debit" ? "debit" : "credit";
    const settings = await getSettings();
    try {
      await serializableTx((tx) => applyAdminWalletChange(tx, { adminId: admin.id, userId, direction: dir, amountMinor: amount.minor, note: reason, settings }));
    } catch (err) {
      if (err instanceof InsufficientFundsError) return fail("Cannot deduct more than the user's current balance");
      if (err instanceof AdminWalletCeilingError) return fail(`A wallet cannot hold more than ${formatMoney(MAX_ADMIN_WALLET_MINOR, settings.currency)}.`);
      if (err instanceof AdminWalletDuplicateError) return fail(DUPLICATE_MESSAGE);
      throw err;
    }
    revalidatePath("/admin");
    revalidatePath("/admin/users");
    return ok(undefined, dir === "credit" ? "Credit added" : "Credit deducted");
  });
}

export async function updateUserRoleAction(userId: string, role: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    assertAssignableRole(role);
    const before = await assertNotAdminTarget(userId);
    if (userId === admin.id) return fail("You cannot change your own role");
    await prisma.user.update({
      where: { id: userId },
      data: role === "USER" ? { role, staffPermissions: Prisma.JsonNull, staffTitle: null } : { role, staffPermissions: before.staffPermissions ?? (normalizePermissions({}) as unknown as Prisma.InputJsonValue) },
    });
    await audit(admin.id, "user.role", { type: "user", id: userId }, { from: before.role, to: role });
    revalidatePath("/admin/users");
    return ok(undefined, `Role set to ${role}`);
  });
}

export async function setUserStatus(userId: string, status: "ACTIVE" | "SUSPENDED", suspendServers = false): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    if (userId === admin.id) return fail("You cannot suspend yourself");
    await assertNotAdminTarget(userId);
    await prisma.user.update({ where: { id: userId }, data: { status } });
    if (status === "SUSPENDED") {
      await prisma.session.deleteMany({ where: { userId } });
      if (suspendServers) {
        const servers = await prisma.server.findMany({ where: { ownerId: userId, status: { notIn: ["SUSPENDED", "TERMINATED", "ARCHIVED"] } } });
        for (const s of servers) await suspendServer(s.id, "Account suspended");
      }
    }
    await audit(admin.id, "user.status", { type: "user", id: userId }, { status, suspendServers });
    revalidatePath("/admin/users");
    return ok(undefined, status === "SUSPENDED" ? "Account suspended" : "Account reactivated");
  });
}

export async function adminResetPassword(userId: string, mode: "link" | "set", newPassword?: string): Promise<ActionResult<{ link?: string }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.role === "ADMIN" && user.id !== admin.id) return fail("403 Forbidden: the Owner account's password can only be changed by the Owner (Dashboard → Account)");
    if (mode === "set") {
      if (!newPassword || newPassword.length < 8) return fail("Password must be at least 8 characters");
      await prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(newPassword, 12) } });
      await audit(admin.id, "user.password_reset", { type: "user", id: userId }, { mode: "set" });
      return ok({}, "Password updated");
    }
    const link = await createResetLink(userId);
    const mail = await sendMail(user.email, "Reset your password", `An administrator generated a password reset link for you (valid 1 hour):\n${link}`);
    await audit(admin.id, "user.password_reset_link", { type: "user", id: userId }, { emailed: mail.delivered });
    return ok({ link }, mail.delivered ? "Reset link emailed (also shown below)" : mail.error ? "Email delivery failed, share this link with the user" : "SMTP not configured, share this link with the user");
  });
}

const profileSchema = z.object({
  name: z.string().trim().min(1).max(60),
  email: z.string().trim().toLowerCase().email(),
  discordUsername: z.string().trim().max(40).nullable(),
});

export async function adminUpdateProfile(userId: string, input: z.input<typeof profileSchema>): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = profileSchema.safeParse(input);
    if (!parsed.success) return fail(parsed.error.issues[0].message);
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (parsed.data.email !== before.email && (await prisma.user.findUnique({ where: { email: parsed.data.email } }))) return fail("Email already in use");
    await prisma.user.update({ where: { id: userId }, data: { ...parsed.data, discordUsername: parsed.data.discordUsername || null } });
    await audit(admin.id, "user.update", { type: "user", id: userId }, {
      before: { name: before.name, email: before.email, discord: before.discordUsername },
      after: parsed.data,
    });
    revalidatePath("/admin/users");
    return ok(undefined, "Profile saved");
  });
}

/** Per-customer spend limits (major units; null = use the global limit). */
export async function setUserLimits(userId: string, limits: { maxOrderAmount: number | null; maxWalletCap: number | null }): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    for (const v of [limits.maxOrderAmount, limits.maxWalletCap]) if (v !== null && (!Number.isFinite(v) || v < 0)) return fail("Limits must be 0 or more");
    const data = {
      maxOrderAmount: limits.maxOrderAmount === null ? null : toMinor(limits.maxOrderAmount),
      maxWalletCap: limits.maxWalletCap === null ? null : toMinor(limits.maxWalletCap),
    };
    await prisma.user.update({ where: { id: userId }, data });
    await audit(admin.id, "user.limits", { type: "user", id: userId }, data);
    revalidatePath("/admin/users");
    return ok(undefined, "Spend limits saved");
  });
}

/* ───────────── Staff accounts (ADMIN only) ───────────── */

export type StaffCreated = { loginUrl: string; email: string };

export async function createStaffAccountAction(input: unknown): Promise<ActionResult<StaffCreated>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = parseStaffCreateInput(input);
    if (!parsed.ok) return fail(parsed.error);
    const d: StaffCreateInput = parsed.data;
    if (await prisma.user.findUnique({ where: { email: d.email } })) return fail("That email is already registered");
    const access = await resolveServerAccess(d);
    if (!access.ok) return fail(access.error);
    const created = await prisma.user.create({
      data: {
        // The role is ALWAYS STAFF here — never taken from the client.
        role: "STAFF",
        name: d.displayName,
        email: d.email,
        passwordHash: await bcrypt.hash(d.password, 12),
        staffTitle: d.staffTitle || null,
        staffPermissions: d.permissions as unknown as Prisma.InputJsonValue,
        serverAccessMode: access.value.serverAccessMode,
        allowedServerIds: access.value.allowedServerIds,
        createdByAdminId: admin.id,
        isActive: true,
        emailVerified: new Date(),
      },
      select: { id: true },
    });
    await audit(admin.id, "staff.create", { type: "user", id: created.id }, { email: d.email, title: d.staffTitle, preset: d.presetName, permissions: d.permissions as unknown as Prisma.InputJsonValue, serverAccess: access.value as unknown as Prisma.InputJsonValue });
    revalidatePath("/admin/users");
    return ok({ loginUrl: `${await requestOrigin()}/login`, email: d.email }, "Staff account created");
  });
}

export type ServerAccessOption = { id: string; name: string; owner: string; ownerName: string | null; ownerEmail: string; software: string; status: string; port: number | null };

/** ADMIN only: every live server for the staff "Selected servers" checklist. */
export async function listServerAccessOptions(): Promise<ActionResult<ServerAccessOption[]>> {
  return safe(async () => {
    await requireAdmin();
    const rows = await prisma.server.findMany({
      where: { status: { notIn: ["TERMINATED", "ARCHIVED"] }, billingState: { not: "DELETED" } },
      select: { id: true, name: true, port: true, software: true, status: true, owner: { select: { name: true, email: true } } },
      orderBy: { name: "asc" },
      take: 2000,
    });
    return ok(rows.map((s) => ({ id: s.id, name: s.name, owner: s.owner.name ?? s.owner.email, ownerName: s.owner.name, ownerEmail: s.owner.email, software: s.software, status: s.status, port: s.port })));
  });
}

/** Validated mode + ids; every selected id must be a real server. */
async function resolveServerAccess(raw: { serverAccessMode?: unknown; allowedServerIds?: unknown }): Promise<{ ok: true; value: StaffServerAccess } | { ok: false; error: string }> {
  const ids = Array.isArray(raw.allowedServerIds) ? raw.allowedServerIds.filter((x): x is string => typeof x === "string") : [];
  const existing = ids.length ? new Set((await prisma.server.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((s) => s.id)) : new Set<string>();
  // Servers that were deleted since the list was saved are dropped quietly: the picker cannot show them, so rejecting them would
  // leave the admin unable to save any change for this staff member.
  return validateServerAccessInput({ ...raw, allowedServerIds: ids.filter((id) => existing.has(id)) }, existing);
}

export async function updateStaffPermissionsAction(userId: string, presetName: string, permissions: Partial<StaffPermissionSet>, staffTitle?: string, access?: { serverAccessMode: string; allowedServerIds: string[] }): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (target.role !== "STAFF") return fail("Permissions can only be edited for staff accounts");
    const next = normalizePermissions({ ...permissions, presetName });
    const title = staffTitle === undefined ? target.staffTitle : staffTitle.trim().slice(0, 60) || null;
    let nextAccess = normalizeServerAccess(target);
    if (access) {
      const v = await resolveServerAccess(access);
      if (!v.ok) return fail(v.error);
      nextAccess = v.value;
    }
    await prisma.user.update({ where: { id: userId }, data: { staffPermissions: next as unknown as Prisma.InputJsonValue, staffTitle: title, serverAccessMode: nextAccess.serverAccessMode, allowedServerIds: nextAccess.allowedServerIds } });
    const before = { perms: normalizePermissions(target.staffPermissions), access: normalizeServerAccess(target) };
    const diff = diffStaffAccess(before, { perms: next, access: nextAccess });
    if (!isEmptyDiff(diff) || title !== target.staffTitle) {
      await audit(admin.id, "staff.permissions", { type: "user", id: userId }, { diff: diff as unknown as Prisma.InputJsonValue, title });
    }
    revalidatePath("/admin/users");
    return ok(undefined, "Permissions saved");
  });
}

export async function setStaffActiveAction(userId: string, active: boolean): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const target = await assertNotAdminTarget(userId);
    if (target.role === "ADMIN" || userId === admin.id) return fail("This account cannot be switched off");
    await prisma.user.update({ where: { id: userId }, data: { isActive: active } });
    let revoked = 0;
    if (!active) revoked = (await prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } })).count;
    await audit(admin.id, "staff.status", { type: "user", id: userId }, { active, sessionsRevoked: revoked, role: target.role });
    revalidatePath("/admin/users");
    return ok(undefined, active ? "Account is active" : `Account suspended, ${revoked} session(s) signed out`);
  });
}

/* ───────────── Permanent account deletion (ADMIN only) ───────────── */

/**
 * Deletes an account for good. Order matters:
 *  1. snapshot email / name / Discord id (the row disappears at step 5);
 *  2. notify FIRST (email + Discord DM, both best-effort) so the person is told even if cleanup half-fails;
 *  3. remove every owned server through removeServerForDeletion (runtime, files, DNS, ports, rows) — remote
 *     failures are collected, never fatal;
 *  4. revoke sessions;
 *  5. delete the User row in one transaction. FK decision: nearly every relation to User is ON DELETE CASCADE
 *     (tickets, messages, notifications, promo redemptions, referrals, sessions, accounts, 2FA…), which is what we
 *     want for personal data. The exceptions are FINANCIAL records (WalletTransaction, Payment): their userId is
 *     required, so before deleting we re-home them on one inert "deleted account" user (no password, suspended) —
 *     the ledger and payment history survive without any personal data. Audit rows keep their text and just lose
 *     the actor link (SET NULL); WalletTransaction.actorId / ServerActivity.userId are SET NULL too;
 *  6. write ADMIN_DELETED_USER afterwards, with the admin as actor (the admin still exists).
 */
export async function deleteUserPermanentlyAction(userId: string, reason: string): Promise<ActionResult<{ remoteFailures: string[] }>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) return fail("User not found");
    assertCanDeleteUser(admin, target, await rootAdminId());
    // Money or servers on the account: the customer must agree first (see requestAccountDeletionAction). Enforced here too,
    // so no client can skip the consent step.
    const facts = await loadDeletionFacts(userId);
    const kind = classifyDeletion(facts);
    if (kind.protected) return fail(`This account has ${kind.reasons.join(", ")}. Send the customer a deletion request instead: it is only deleted if they agree.`);
    // An empty account needs only the owner's confirmation; the reason is optional and defaults to a neutral text.
    const raw = typeof reason === "string" && reason.trim() ? reason : DELETION_DEFAULT_REASON;
    const parsed = normalizeDeletionReason(raw);
    if (!parsed.ok) return fail(parsed.error);
    const { remoteFailures, message } = await performAccountDeletion(admin.id, userId, parsed.reason, { kind: "admin" });
    revalidatePath("/admin/users");
    revalidatePath("/admin/servers");
    revalidatePath("/admin/audit");
    return ok({ remoteFailures }, message);
  });
}
