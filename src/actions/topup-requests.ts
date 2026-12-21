"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireUser } from "@/lib/session";
import { audit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { getSettings } from "@/lib/settings";
import { adjustWallet } from "@/lib/wallet";
import { linkBase } from "@/lib/request-origin";
import { validateTopUpAmount } from "@/lib/topup";
import { notifyTopupRequest } from "@/lib/topup-webhook";
import { fail, ok, safe, type ActionResult } from "@/lib/action";
import { formatMoney } from "@/lib/money";
import { createTicket } from "@/actions/tickets";
import { canResolveTopup, generateTopupCode, MAX_APPROVE_MINOR, MAX_PENDING_PER_USER, parseTopupInput, supportTicketUrl, TOPUP_METHOD_LABEL, TOPUP_CODE_RE, topupTicketSubject, websiteTicketContent, type TopupInput, type TopupMethodKey } from "@/lib/topup-request";

export type CreatedTopupRequest = { code: string; email: string; amount: number | null; method: TopupMethodKey; discordUrl: string | null; /** BANK_TRANSFER only: the website ticket opened in the same step, null when it could not be opened (the card then offers a retry button) */ ticket: TopupWebsiteTicket | null };

class AlreadyResolved extends Error {}

/**
 * Customer: ask for a manual top-up. Always stored as PENDING and never touches the wallet; a Discord notification is
 * sent in the background and its failure cannot affect this request.
 */
export async function createTopupRequestAction(input: TopupInput): Promise<ActionResult<CreatedTopupRequest>> {
  return safe(async () => {
    const user = await requireUser();
    const parsed = parseTopupInput(input);
    if (!parsed.ok) return fail(parsed.error);
    const settings = await getSettings();
    if (parsed.amountMinor !== null) {
      const limit = validateTopUpAmount(user, settings, parsed.amountMinor);
      if (limit) return fail(limit);
    }
    const open = await prisma.walletTopupRequest.count({ where: { userId: user.id, status: "PENDING" } });
    if (open >= MAX_PENDING_PER_USER) return fail(`You already have ${MAX_PENDING_PER_USER} requests waiting. Wait for them to be reviewed first.`);

    let row;
    for (let attempt = 0; attempt < 6 && !row; attempt++) {
      try {
        // status is fixed here, never taken from the client
        row = await prisma.walletTopupRequest.create({ data: { code: generateTopupCode(), userId: user.id, amount: parsed.amountMinor, method: parsed.method, status: "PENDING" } });
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
      }
    }
    if (!row) return fail("Could not create a request code, please try again.");

    const adminUrl = `${await linkBase()}/admin`;
    void notifyTopupRequest({ code: row.code, name: user.name, email: user.email, amountMinor: row.amount, method: parsed.method, currency: settings.currency, adminUrl }, settings.brandName);
    // One tap for bank transfer: open the website ticket now. Any failure leaves the request intact and the card offers the button instead.
    let ticket: TopupWebsiteTicket | null = null;
    if (parsed.method === "BANK_TRANSFER") {
      try {
        const t = await ensureTopupWebsiteTicket(user, row, settings.currency);
        ticket = t.ok ? t.data! : null;
      } catch (e) {
        if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_")) throw e;
        console.error("topup: website ticket not opened", e instanceof Error ? e.name : "error");
      }
    }
    revalidatePath("/dashboard/wallet");
    return ok({ code: row.code, email: user.email, amount: row.amount, method: parsed.method, discordUrl: settings.discordInviteUrl ?? null, ticket }, `Request ${row.code} created`);
  });
}

export type TopupWebsiteTicket = { ticketId: number; url: string; existing: boolean };

/**
 * The single idempotent path to a request's website ticket: reuse the customer's BILLING ticket for this code if it
 * exists, otherwise open one through createTicket (auth, staff permission, open-ticket limit, #tickets alert).
 */
async function ensureTopupWebsiteTicket(user: { id: string; email: string }, req: { code: string; amount: number | null; method: TopupMethodKey }, currency: string): Promise<ActionResult<TopupWebsiteTicket>> {
  const subject = topupTicketSubject(req.code);
  const existing = await prisma.ticket.findFirst({ where: { userId: user.id, category: "BILLING", subject }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (existing) return ok<TopupWebsiteTicket>({ ticketId: existing.id, url: supportTicketUrl(existing.id), existing: true });
  const content = websiteTicketContent({ code: req.code, email: user.email, amountMinor: req.amount, method: req.method, currency });
  const created = await createTicket({ subject: content.subject, category: "BILLING", body: content.body });
  if (!created.ok) return fail(created.error);
  return ok<TopupWebsiteTicket>({ ticketId: created.data!.id, url: supportTicketUrl(created.data!.id), existing: false }, created.message);
}

/**
 * Customer: open (or reopen) the website ticket for one of their own PENDING top-up requests, pre-filled with the code,
 * method and amount. Goes through createTicket (auth, staff permission, open-ticket limit, #tickets alert). The top-up
 * request itself is untouched and was already announced on the top-up webhook when it was created.
 */
export async function openTopupWebsiteTicketAction(code: string): Promise<ActionResult<TopupWebsiteTicket>> {
  return safe(async () => {
    const user = await requireUser();
    if (typeof code !== "string" || !TOPUP_CODE_RE.test(code)) return fail("Invalid order code");
    const req = await prisma.walletTopupRequest.findFirst({ where: { code, userId: user.id } });
    if (!req) return fail("Request not found");
    if (req.status !== "PENDING") return fail("This request was already reviewed.");
    return ensureTopupWebsiteTicket(user, req, (await getSettings()).currency);
  });
}

/** Admin only: credit the wallet and mark the request APPROVED, exactly once, in one serializable transaction. */
export async function approveTopupRequestAction(requestId: string, amountMajor?: number): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const req = await prisma.walletTopupRequest.findUnique({ where: { id: requestId }, include: { user: { select: { email: true } } } });
    if (!req) return fail("Request not found");
    if (!canResolveTopup(req.status)) return fail("This request was already reviewed.");
    const override = amountMajor === undefined ? null : Math.round(Number(amountMajor) * 100);
    const amount = req.amount ?? override;
    if (amount === null || !Number.isSafeInteger(amount) || amount <= 0) return fail("Enter the amount to credit for this request.");
    if (amount > MAX_APPROVE_MINOR) return fail("That amount is too large to credit in one step.");
    try {
      await prisma.$transaction(
        async (tx) => {
          const claimed = await tx.walletTopupRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: "APPROVED", resolvedAt: new Date(), resolvedBy: admin.id, amount } });
          if (!claimed.count) throw new AlreadyResolved();
          await adjustWallet(tx, { userId: req.userId, amount, type: "DEPOSIT", note: `${TOPUP_METHOD_LABEL[req.method]} top-up ${req.code}`, actorId: admin.id, reference: req.code });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (e) {
      if (e instanceof AlreadyResolved) return fail("This request was already reviewed.");
      throw e;
    }
    const currency = (await getSettings()).currency;
    await audit(admin.id, "wallet.topup_approved", { type: "user", id: req.userId }, { code: req.code, email: req.user.email, method: req.method, amount });
    await notifyUser(req.userId, { title: "Top-up approved", body: `Your top-up ${req.code} was approved: ${formatMoney(amount, currency)} was added to your wallet.`, level: "success", link: "/dashboard/wallet" }).catch(() => undefined);
    revalidatePath("/admin");
    revalidatePath("/dashboard/wallet");
    return ok(undefined, `${req.code} approved: ${formatMoney(amount, currency)} credited`);
  });
}

/** Admin only: decline a request (optional reason); the wallet is untouched. */
export async function rejectTopupRequestAction(requestId: string, reason?: string): Promise<ActionResult> {
  return safe(async () => {
    const admin = await requireAdmin();
    const note = typeof reason === "string" && reason.trim() ? reason.replace(/\s+/g, " ").trim().slice(0, 300) : null;
    const claimed = await prisma.walletTopupRequest.updateMany({ where: { id: requestId, status: "PENDING" }, data: { status: "REJECTED", resolvedAt: new Date(), resolvedBy: admin.id, note } });
    if (!claimed.count) return fail("This request was already reviewed.");
    const req = await prisma.walletTopupRequest.findUniqueOrThrow({ where: { id: requestId }, include: { user: { select: { email: true } } } });
    await audit(admin.id, "wallet.topup_rejected", { type: "user", id: req.userId }, { code: req.code, email: req.user.email, method: req.method, reason: note });
    await notifyUser(req.userId, { title: "Top-up request declined", body: `Your top-up request ${req.code} was declined${note ? `: ${note}` : "."} Nothing was added to your wallet. Open a ticket if you have questions.`, level: "info", link: "/dashboard/support" }).catch(() => undefined);
    revalidatePath("/admin");
    return ok(undefined, `${req.code} rejected`);
  });
}
