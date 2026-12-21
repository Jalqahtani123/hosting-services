"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireUser } from "@/lib/session";
import { rootAdminId } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { assertCanDeleteUser, normalizeDeletionReason } from "@/lib/account-deletion";
import { canResolve, classifyDeletion, deletionRequestBody, DELETION_REQUEST_TITLE, type DeletionFacts } from "@/lib/deletion-request";
import { loadDeletionFacts, performAccountDeletion } from "@/lib/account-deletion-service";

export type PendingDeletion = { id: string; reason: string; createdAt: string; walletBalance: number; lifetimeSpend: number; activeServers: number };
export type DeletionPreflight = { facts: DeletionFacts; protected: boolean; reasons: string[]; pending: PendingDeletion | null };

const toPending = (r: { id: string; reason: string; createdAt: Date; walletBalance: number; lifetimeSpend: number; activeServers: number }): PendingDeletion => ({
  id: r.id,
  reason: r.reason,
  createdAt: r.createdAt.toISOString(),
  walletBalance: r.walletBalance,
  lifetimeSpend: r.lifetimeSpend,
  activeServers: r.activeServers,
});

/** Admin: what the account holds (decides plain confirmation vs. consent request) and any request already open. */
export async function deletionPreflightAction(userId: string): Promise<ActionResult<DeletionPreflight>> {
  return safe(async () => {
    await requireAdmin();
    const facts = await loadDeletionFacts(userId);
    const kind = classifyDeletion(facts);
    const pending = await prisma.accountDeletionRequest.findFirst({ where: { userId, status: "PENDING" }, orderBy: { createdAt: "desc" } });
    return ok({ facts, protected: kind.protected, reasons: kind.reasons, pending: pending ? toPending(pending) : null });
  });
}

/** Admin: ask the customer to agree to deletion. Creates a pending request and an in-site inbox notice; deletes nothing. */
export async function requestAccountDeletionAction(userId: string, reason: string): Promise<ActionResult<PendingDeletion>> {
  return safe(async () => {
    const admin = await requireAdmin();
    const parsed = normalizeDeletionReason(reason);
    if (!parsed.ok) return fail(parsed.error);
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) return fail("User not found");
    assertCanDeleteUser(admin, target, await rootAdminId());
    const facts = await loadDeletionFacts(userId);
    if (!classifyDeletion(facts).protected) return fail("This account is empty, so it can be deleted directly without asking.");
    const open = await prisma.accountDeletionRequest.findFirst({ where: { userId, status: "PENDING" } });
    if (open) return fail("A deletion request is already waiting for this customer's answer. Cancel it first to send a new one.");
    let created;
    try {
      created = await prisma.accountDeletionRequest.create({
        data: { userId, requestedById: admin.id, reason: parsed.reason, walletBalance: facts.walletBalance, lifetimeSpend: facts.lifetimeSpend, activeServers: facts.activeServers },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail("A deletion request is already waiting for this customer's answer.");
      throw e;
    }
    const currency = (await getSettings()).currency;
    await notifyUser(userId, {
      title: DELETION_REQUEST_TITLE,
      body: deletionRequestBody(parsed.reason, { walletBalance: facts.walletBalance, lifetimeSpend: facts.lifetimeSpend, activeServers: facts.activeServers }, currency),
      level: "danger",
      link: "/dashboard",
    });
    await audit(admin.id, "account.deletion_requested", { type: "user", id: userId }, { requestId: created.id, email: target.email, reason: parsed.reason, ...facts });
    revalidatePath("/admin/users");
    revalidatePath("/admin/audit");
    return ok(toPending(created), "Deletion request sent. Nothing is deleted unless the customer agrees.");
  });
}

/** Admin: withdraw a request that is still waiting. */
export async function cancelDeletionRequestAction(requestId: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const claimed = await prisma.accountDeletionRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: "CANCELLED", resolvedAt: new Date() } });
    if (!claimed.count) return fail("This request is no longer pending.");
    const req = await prisma.accountDeletionRequest.findUniqueOrThrow({ where: { id: requestId } });
    await prisma.notification.updateMany({ where: { userId: req.userId, title: DELETION_REQUEST_TITLE, readAt: null }, data: { readAt: new Date() } });
    await notifyUser(req.userId, { title: "The deletion request was cancelled", body: "The owner cancelled the request to delete your account. Your account stays as it is.", level: "info", link: "/dashboard" });
    await audit(admin.id, "account.deletion_cancelled", { type: "user", id: req.userId }, { requestId });
    revalidatePath("/admin/users");
    revalidatePath("/admin/audit");
    return ok(undefined, "Deletion request cancelled");
  });
}

/** Customer: Agree finalizes the deletion, Decline keeps the account. Only the account holder can answer, and only once. */
export async function respondDeletionRequestAction(requestId: string, decision: "AGREE" | "DECLINE"): Promise<ActionResult<{ deleted: boolean }>> {
  return safe(async () => {
    const user = await requireUser();
    if (decision !== "AGREE" && decision !== "DECLINE") return fail("Choose Agree or Decline");
    const req = await prisma.accountDeletionRequest.findUnique({ where: { id: requestId } });
    // someone else's request looks like it does not exist
    if (!req || req.userId !== user.id) return fail("Request not found");
    if (!canResolve(req.status)) return fail("This request was already answered or cancelled.");

    // atomic claim: a double click or a concurrent cancel can only win once
    const status = decision === "AGREE" ? "APPROVED" : "DECLINED";
    const claimed = await prisma.accountDeletionRequest.updateMany({ where: { id: requestId, userId: user.id, status: "PENDING" }, data: { status, resolvedAt: new Date() } });
    if (!claimed.count) return fail("This request was already answered or cancelled.");

    if (decision === "DECLINE") {
      await prisma.notification.updateMany({ where: { userId: user.id, title: DELETION_REQUEST_TITLE, readAt: null }, data: { readAt: new Date() } });
      await notifyUser(req.requestedById, { title: "A customer declined account deletion", body: `${user.email} declined the deletion request. The account was kept.`, level: "info", link: "/admin/users", email: false }).catch(() => undefined);
      await audit(user.id, "account.deletion_declined", { type: "user", id: user.id }, { requestId, requestedBy: req.requestedById, reason: req.reason });
      revalidatePath("/admin/users");
      return ok<{ deleted: boolean }>({ deleted: false }, "You declined. Your account stays as it is.");
    }

    const target = await prisma.user.findUnique({ where: { id: user.id } });
    try {
      if (!target) throw new Error("User not found");
      assertCanDeleteUser({ id: req.requestedById, role: "ADMIN" }, target, await rootAdminId());
      await audit(user.id, "account.deletion_approved", { type: "user", id: user.id }, { requestId, requestedBy: req.requestedById, reason: req.reason, walletBalance: req.walletBalance, lifetimeSpend: req.lifetimeSpend, activeServers: req.activeServers });
      await performAccountDeletion(req.requestedById, user.id, req.reason, { kind: "customer_agreed", requestId }, { agreedByCustomer: true });
    } catch (err) {
      // nothing was deleted: reopen the request so the customer (or the owner) can try again
      await prisma.accountDeletionRequest.updateMany({ where: { id: requestId, status: "APPROVED" }, data: { status: "PENDING", resolvedAt: null } }).catch(() => undefined);
      throw err;
    }
    revalidatePath("/admin/users");
    revalidatePath("/admin/audit");
    return ok<{ deleted: boolean }>({ deleted: true }, "Your account was deleted.");
  });
}
