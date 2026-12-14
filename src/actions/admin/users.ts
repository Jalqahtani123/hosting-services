"use server";

import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { z } from "zod";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaff } from "@/lib/session";
import { audit } from "@/lib/audit";
import { adjustWallet, InsufficientFundsError } from "@/lib/wallet";
import { createResetLink } from "@/lib/reset";
import { sendMail } from "@/lib/mail";
import { suspendServer } from "@/lib/servers";
import { formatMoney, toMinor } from "@/lib/money";
import { effectiveLimits } from "@/lib/limits";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

export type UserDetail = {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  role: Role;
  status: "ACTIVE" | "SUSPENDED";
  walletBalance: number;
  maxOrderAmount: number | null;
  maxWalletCap: number | null;
  discordUsername: string | null;
  providers: string[];
  hasPassword: boolean;
  totpEnabled: boolean;
  activeSessions: number;
  createdAt: string;
  lastLoginAt: string | null;
  servers: { id: string; name: string; status: string; ramGb: number }[];
  transactions: { id: string; type: string; amount: number; balanceAfter: number; note: string | null; createdAt: string; actor: string | null }[];
};

export async function getUserDetail(userId: string): Promise<ActionResult<UserDetail>> {
  return safe(async () => {
    await requireStaff();
    const u = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        accounts: { select: { provider: true } },
        servers: { where: { status: { not: "TERMINATED" } }, select: { id: true, name: true, status: true, ramGb: true } },
        walletTransactions: { orderBy: { createdAt: "desc" }, take: 100, include: { actor: { select: { name: true, email: true } } } },
      },
    });
    if (!u) return fail("User not found");
    const activeSessions = await prisma.userSession.count({ where: { userId: u.id, revokedAt: null } });
    return ok({
      totpEnabled: u.totpEnabled,
      activeSessions,
      id: u.id,
      name: u.name,
      email: u.email,
      image: u.image,
      role: u.role,
      status: u.status,
      walletBalance: u.walletBalance,
      maxOrderAmount: u.maxOrderAmount,
      maxWalletCap: u.maxWalletCap,
      discordUsername: u.discordUsername,
      providers: [...new Set([...u.accounts.map((a) => a.provider), ...(u.passwordHash ? ["email"] : [])])],
      hasPassword: !!u.passwordHash,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
      servers: u.servers,
      transactions: u.walletTransactions.map((t) => ({
        id: t.id,
        type: t.type,
        amount: t.amount,
        balanceAfter: t.balanceAfter,
        note: t.note,
        createdAt: t.createdAt.toISOString(),
        actor: t.actor ? t.actor.name ?? t.actor.email : null,
      })),
    });
  });
}

export async function adminAdjustWallet(userId: string, amountMajor: number, direction: "credit" | "debit", note: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const amount = toMinor(Math.abs(amountMajor));
    if (!(amount > 0)) return fail("Enter an amount greater than zero");
    if (!note.trim()) return fail("A reason note is required for wallet adjustments");
    if (direction === "credit") {
      const [target, settings] = await Promise.all([prisma.user.findUniqueOrThrow({ where: { id: userId } }), prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } })]);
      const { maxWalletCap } = effectiveLimits(target, settings);
      if (maxWalletCap !== null && target.walletBalance + amount > maxWalletCap) {
        return fail(`This would put the wallet above its cap of ${formatMoney(maxWalletCap, settings.currency)}. Raise this customer's wallet cap below first.`);
      }
    }
    try {
      await prisma.$transaction(async (tx) => {
        await adjustWallet(tx, {
          userId,
          amount: direction === "credit" ? amount : -amount,
          type: direction === "credit" ? "DEPOSIT" : "ADMIN_ADJUSTMENT",
          note: note.trim(),
          actorId: admin.id,
        });
        await audit(admin.id, direction === "credit" ? "wallet.credit" : "wallet.debit", { type: "user", id: userId }, { amount, note }, tx);
      });
    } catch (err) {
      if (err instanceof InsufficientFundsError) return fail("Cannot deduct more than the user's current balance");
      throw err;
    }
    revalidatePath("/admin/users");
    return ok(undefined, direction === "credit" ? "Credit added" : "Credit deducted");
  });
}

export async function setUserRole(userId: string, role: Role): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    if (!["USER", "STAFF", "ADMIN"].includes(role)) return fail("Invalid role");
    if (userId === admin.id && role !== "ADMIN") return fail("You cannot remove your own admin role");
    const before = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await prisma.user.update({ where: { id: userId }, data: { role } });
    await audit(admin.id, "user.role", { type: "user", id: userId }, { from: before.role, to: role });
    revalidatePath("/admin/users");
    return ok(undefined, `Role set to ${role}`);
  });
}

export async function setUserStatus(userId: string, status: "ACTIVE" | "SUSPENDED", suspendServers = false): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    if (userId === admin.id) return fail("You cannot suspend yourself");
    await prisma.user.update({ where: { id: userId }, data: { status } });
    if (status === "SUSPENDED") {
      await prisma.session.deleteMany({ where: { userId } });
      if (suspendServers) {
        const servers = await prisma.server.findMany({ where: { ownerId: userId, status: { notIn: ["SUSPENDED", "TERMINATED"] } } });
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
    if (mode === "set") {
      if (!newPassword || newPassword.length < 8) return fail("Password must be at least 8 characters");
      await prisma.user.update({ where: { id: userId }, data: { passwordHash: await bcrypt.hash(newPassword, 12) } });
      await audit(admin.id, "user.password_reset", { type: "user", id: userId }, { mode: "set" });
      return ok({}, "Password updated");
    }
    const link = await createResetLink(userId);
    const mail = await sendMail(user.email, "Reset your password", `An administrator generated a password reset link for you (valid 1 hour):\n${link}`);
    await audit(admin.id, "user.password_reset_link", { type: "user", id: userId }, { emailed: mail.delivered });
    return ok({ link }, mail.delivered ? "Reset link emailed (also shown below)" : "SMTP not configured — share this link with the user");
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
