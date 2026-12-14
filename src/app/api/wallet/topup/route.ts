import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { validateTopUpAmount } from "@/lib/topup";
import { sniffImage, MAX_RECEIPT_BYTES } from "@/lib/image-sniff";
import { uploadsRoot } from "@/lib/paths";
import { notifyDiscord } from "@/lib/discord";
import { formatMoney, toMinor } from "@/lib/money";

export const dynamic = "force-dynamic";

/** Bank / Fawran / QIB transfer top-up request with an optional receipt image → HIGH priority TOPUP ticket. */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  const form = await req.formData();
  const settings = await prisma.siteSettings.findUniqueOrThrow({ where: { id: "default" } });
  const amount = toMinor(Number(form.get("amount")));
  const invalid = validateTopUpAmount(user, settings, amount);
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  const method = String(form.get("method") ?? "Bank transfer").slice(0, 40);
  const note = String(form.get("note") ?? "").trim().slice(0, 2000);

  let receipt: { buf: Buffer; mime: string; name: string } | null = null;
  const file = form.get("receipt");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_RECEIPT_BYTES) return NextResponse.json({ error: "Receipt images can be at most 5 MB" }, { status: 413 });
    const buf = Buffer.from(await file.arrayBuffer());
    const mime = sniffImage(buf);
    if (!mime) return NextResponse.json({ error: "The receipt must be a PNG, JPG or WebP image" }, { status: 400 });
    receipt = { buf, mime, name: file.name.replace(/[^\w.\- ]/g, "_").slice(0, 80) || "receipt" };
  }

  const open = await prisma.ticket.count({ where: { userId: user.id, status: { in: ["OPEN", "PENDING"] } } });
  if (open >= 10) return NextResponse.json({ error: "You have too many open tickets — please wait for staff to reply." }, { status: 429 });

  const money = formatMoney(amount, settings.currency);
  const ticket = await prisma.ticket.create({
    data: {
      userId: user.id,
      subject: `Top-up request: ${money} (${method})`,
      category: "TOPUP",
      priority: "HIGH",
      topUpAmount: amount,
      messages: { create: { authorId: user.id, body: note || `I sent ${money} via ${method}.${receipt ? " Receipt attached." : ""}` } },
    },
  });
  if (receipt) {
    const dir = path.join(uploadsRoot(), "receipts");
    await fs.mkdir(dir, { recursive: true });
    const ext = receipt.mime === "image/png" ? "png" : receipt.mime === "image/webp" ? "webp" : "jpg";
    const stored = path.join(dir, `${ticket.id}-${Date.now().toString(36)}.${ext}`);
    await fs.writeFile(stored, receipt.buf);
    await prisma.ticketAttachment.create({ data: { ticketId: ticket.id, filename: receipt.name, mime: receipt.mime, size: receipt.buf.length, path: stored } });
  }
  void notifyDiscord("topup", `💰 Top-up request #${ticket.id}`, `**${user.name ?? user.email}** sent ${money} via ${method}${receipt ? " (receipt attached)" : ""}.`);
  return NextResponse.json({ ok: true, ticketId: ticket.id });
}
