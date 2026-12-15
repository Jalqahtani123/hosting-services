import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { getSessionUser, isStaff } from "@/lib/session";
import { getEffectivePermissions } from "@/lib/rbac";
import { backupsRoot } from "@/lib/paths";

export const dynamic = "force-dynamic";

/** Staff-only download of world archives kept for World Backup Hold tickets. */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const user = await getSessionUser();
  if (!user || !isStaff(user) || !getEffectivePermissions(user).canManageGraceHolds) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { file } = await params;
  if (!/^[\w-]+\.tar\.gz$/.test(file)) return NextResponse.json({ error: "Invalid file" }, { status: 400 });
  const full = path.join(backupsRoot(), "archives", file);
  const stat = await fs.promises.stat(full).catch(() => null);
  if (!stat) return NextResponse.json({ error: "Archive not found" }, { status: 404 });
  return new NextResponse(Readable.toWeb(fs.createReadStream(full)) as ReadableStream, {
    headers: { "Content-Type": "application/gzip", "Content-Length": String(stat.size), "Content-Disposition": `attachment; filename="${file}"` },
  });
}
