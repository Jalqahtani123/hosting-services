import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { replaceWorldFromZip, zipWorld } from "@/lib/world";
import { powerServer } from "@/lib/servers";
import { audit } from "@/lib/audit";
import { DESTRUCTIVE_STAFF_MESSAGE } from "@/lib/access";
import { isRestoreConfirmed } from "@/lib/dnd-helpers";
import { guard, errorJson } from "../guard";

export const dynamic = "force-dynamic";

/** Download the world as a .zip (also allowed during the unpaid grace period). */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "files");
  if ("error" in g) return g.error;
  try {
    const { file, name } = await zipWorld(g.server);
    const stat = await fs.promises.stat(file);
    const stream = fs.createReadStream(file);
    stream.on("close", () => void fs.promises.rm(path.dirname(file), { recursive: true, force: true }));
    return new NextResponse(Readable.toWeb(stream) as ReadableStream, {
      headers: { "Content-Type": "application/zip", "Content-Length": String(stat.size), "Content-Disposition": `attachment; filename="${name}"` },
    });
  } catch (err) {
    return errorJson(err, 400);
  }
}

/** Replace the world with an uploaded .zip — the server is stopped first and started again after. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "properties");
  if ("error" in g) return g.error;
  if (!g.perms.destructive) return NextResponse.json({ error: DESTRUCTIVE_STAFF_MESSAGE }, { status: 403 });
  try {
    const form = await req.formData();
    // Replacing the world is destructive: the browser must send an explicit confirmation after the customer agreed.
    if (!isRestoreConfirmed(form.get("confirmed"))) return NextResponse.json({ error: "Confirm the restore before replacing the world" }, { status: 400 });
    const file = form.get("world");
    if (!(file instanceof File) || !file.name.toLowerCase().endsWith(".zip")) return NextResponse.json({ error: "Upload a .zip file" }, { status: 400 });
    const wasRunning = g.server.status === "RUNNING" || g.server.status === "STARTING";
    if (wasRunning) await powerServer(id, "stop");
    await replaceWorldFromZip(g.server, Buffer.from(await file.arrayBuffer()));
    await audit(g.user.id, "server.tool", { type: "server", id }, { tool: "world.upload", file: file.name, bytes: file.size });
    if (wasRunning) await powerServer(id, "start");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorJson(err, 400);
  }
}
