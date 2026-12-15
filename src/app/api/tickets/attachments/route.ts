import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getSessionUser, isStaff } from "@/lib/session";
import { getEffectivePermissions } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { uploadsRoot } from "@/lib/paths";
import { MAX_IMAGES_PER_TICKET, MAX_TICKET_IMAGES, MAX_UPLOAD_REQUEST_BYTES, checkImage, safeDisplayName } from "@/lib/ticket-uploads";

export const dynamic = "force-dynamic";

/**
 * Screenshot upload for a ticket the caller owns (or staff who may reply). Files are checked by their real bytes, written
 * under UPLOADS_DATA_DIR/tickets/<ticketId>/ (a persistent volume, never public/), and only ever served back through
 * GET /api/tickets/attachments/[id], which re-checks who is asking.
 */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Please sign in" }, { status: 401 });
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_UPLOAD_REQUEST_BYTES) return NextResponse.json({ error: "Too much data. Up to 5 images, 5 MB each." }, { status: 413 });

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Invalid upload" }, { status: 400 });
  const ticketId = Number(form.get("ticketId"));
  const files = form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f);
  if (!Number.isInteger(ticketId) || ticketId < 1) return NextResponse.json({ error: "Missing ticket" }, { status: 400 });
  if (files.length === 0) return NextResponse.json({ error: "Choose at least one image" }, { status: 400 });
  if (files.length > MAX_TICKET_IMAGES) return NextResponse.json({ error: `Up to ${MAX_TICKET_IMAGES} images at a time` }, { status: 400 });

  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { id: true, userId: true, status: true } });
  const owner = ticket?.userId === user.id;
  const staffOk = isStaff(user) && getEffectivePermissions(user).canReplyTickets;
  if (!ticket || (!owner && !staffOk)) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  if (ticket.status === "CLOSED" && !isStaff(user)) return NextResponse.json({ error: "This ticket is closed" }, { status: 400 });
  const existing = await prisma.ticketAttachment.count({ where: { ticketId } });
  if (existing + files.length > MAX_IMAGES_PER_TICKET) return NextResponse.json({ error: "This ticket has reached its image limit" }, { status: 400 });

  // validate everything before writing anything
  const checked: { file: File; bytes: Buffer; mime: string; ext: string }[] = [];
  for (const file of files) {
    if (file.size > 5 * 1024 * 1024) return NextResponse.json({ error: `${file.name || "An image"} is over 5 MB` }, { status: 400 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const c = checkImage(file.name || "image", bytes);
    if (!c.ok) return NextResponse.json({ error: c.error }, { status: 400 });
    checked.push({ file, bytes, mime: c.mime, ext: c.ext });
  }

  const dir = path.join(uploadsRoot(), "tickets", String(ticketId));
  await fs.mkdir(dir, { recursive: true });
  const saved: { id: string; filename: string }[] = [];
  const written: string[] = [];
  try {
    for (const c of checked) {
      const target = path.join(dir, `${randomUUID()}.${c.ext}`);
      await fs.writeFile(target, c.bytes, { flag: "wx" });
      written.push(target);
      const row = await prisma.ticketAttachment.create({ data: { ticketId, filename: safeDisplayName(c.file.name, c.ext), mime: c.mime, size: c.bytes.length, path: target }, select: { id: true, filename: true } });
      saved.push(row);
    }
  } catch (err) {
    console.error("[tickets] upload failed", err);
    await Promise.all(written.map((p) => fs.rm(p, { force: true })));
    await prisma.ticketAttachment.deleteMany({ where: { id: { in: saved.map((s) => s.id) } } });
    return NextResponse.json({ error: "Could not save the images, try again" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, attachments: saved });
}
