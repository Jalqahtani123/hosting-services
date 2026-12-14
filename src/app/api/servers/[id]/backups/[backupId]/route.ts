import fs from "node:fs";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { backupDownloadUrl } from "@/lib/backups";
import { guard, errorJson } from "../../guard";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ id: string; backupId: string }> }) {
  const { id, backupId } = await params;
  const g = await guard(id, "backups");
  if ("error" in g) return g.error;
  const backup = await prisma.backup.findFirst({ where: { id: backupId, serverId: id } });
  if (!backup || backup.status !== "READY") return NextResponse.json({ error: "Backup not found" }, { status: 404 });
  try {
    const remote = await backupDownloadUrl(g.server, backup);
    if (remote) return NextResponse.redirect(remote);
    if (!backup.path) return NextResponse.json({ error: "Archive missing" }, { status: 404 });
    const stat = await fs.promises.stat(backup.path);
    const stream = Readable.toWeb(fs.createReadStream(backup.path)) as ReadableStream;
    const safeName = `${g.server.name}-${backup.name}`.replace(/[^\w.-]+/g, "_");
    return new NextResponse(stream, {
      headers: {
        "Content-Type": "application/gzip",
        "Content-Length": String(stat.size),
        "Content-Disposition": `attachment; filename="${safeName}.tar.gz"`,
      },
    });
  } catch (err) {
    return errorJson(err);
  }
}
