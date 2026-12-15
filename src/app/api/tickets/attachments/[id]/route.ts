import fs from "node:fs/promises";
import { NextResponse } from "next/server";
import { getSessionUser, isStaff } from "@/lib/session";
import { getEffectivePermissions } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { uploadsRoot } from "@/lib/paths";
import { pathInside } from "@/lib/ticket-uploads";

export const dynamic = "force-dynamic";

/** Ticket images: visible to the ticket owner and to staff who can see tickets or receipts. Never served from public/. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const att = await prisma.ticketAttachment.findUnique({ where: { id }, include: { ticket: { select: { userId: true } } } });
  const perms = isStaff(user) ? getEffectivePermissions(user) : null;
  const staffOk = !!perms && (perms.canViewTickets || perms.canViewTopUpReceipts);
  if (!att || (att.ticket.userId !== user.id && !staffOk)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const file = pathInside(uploadsRoot(), att.path);
  const data = file ? await fs.readFile(file).catch(() => null) : null;
  if (!data) return NextResponse.json({ error: "File missing" }, { status: 404 });
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": att.mime,
      "Content-Disposition": `inline; filename="${att.filename.replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=3600",
    },
  });
}
