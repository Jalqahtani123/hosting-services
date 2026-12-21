"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/session";
import { ForbiddenError } from "@/lib/rbac";
import { creditPaidUncredited, logManualTopup, TopupError } from "@/lib/topup-credit";
import { extractLast4 } from "@/lib/topup-audit";
import { formatMoney, toMinor } from "@/lib/money";
import { fail, ok, safe, type ActionResult } from "@/lib/action";

/** Only the single ADMIN may mint wallet money here. Staff get a thrown 403 (never a redirect). */
async function adminActor() {
  const user = await requireUser();
  if (user.role !== "ADMIN") throw new ForbiddenError("403 Forbidden: only the Owner can credit wallets");
  return user;
}

async function serializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<ActionResult<T>> {
  try {
    return ok(await prisma.$transaction(fn, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }));
  } catch (err) {
    if (err instanceof TopupError) return fail(err.message);
    if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2034" || err.code === "P2002")) return fail("Another change was applied at the same time, refresh and check before retrying");
    throw err;
  }
}

export async function creditUncreditedPaymentAction(paymentId: string, note?: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await adminActor();
    const res = await serializable((tx) => creditPaidUncredited(tx, { paymentId, adminId: admin.id, note: (note ?? "").trim().slice(0, 300) || "Verified paid at gateway, credited by admin" }));
    if (!res.ok) return res;
    revalidatePath("/admin/topups");
    return ok(undefined, `Credited +${formatMoney(res.data!.amount, "QAR")} to wallet`);
  });
}

export async function logManualTopupAction(input: { userEmail: string; amountMajor: number; cardLast4: string; reference: string }): Promise<ActionResult> {
  return safe(async () => {
    const admin = await adminActor();
    const last4 = extractLast4(input.cardLast4);
    if (!last4 || input.cardLast4.replace(/\D/g, "").length !== 4) return fail("Card last 4 must be exactly 4 digits (never enter a full card number)");
    const amount = toMinor(Number(input.amountMajor));
    if (!Number.isFinite(amount) || amount <= 0) return fail("Enter an amount greater than zero");
    const user = await prisma.user.findFirst({ where: { email: { equals: input.userEmail.trim(), mode: "insensitive" } }, select: { id: true } });
    if (!user) return fail("No customer with that email");
    const res = await serializable((tx) => logManualTopup(tx, { userId: user.id, amount, last4, reference: input.reference, adminId: admin.id }));
    if (!res.ok) return res;
    revalidatePath("/admin/topups");
    return ok(undefined, `Logged and credited ${formatMoney(amount, "QAR")}`);
  });
}
