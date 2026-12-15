import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { adminOr403 } from "@/lib/admin-api";
import { audit } from "@/lib/audit";
import { serversRoot } from "@/lib/paths";
import { serverFolderName } from "@/lib/server-paths";
import { realArchivedFolder, realServerFolder } from "@/lib/server-archive";
import { zipDirectoryStream } from "@/lib/zip-stream";

export const dynamic = "force-dynamic";

/** ADMIN only. Streams a ZIP of the server's folder (live or archived) as customer_<slug>.zip — nothing is buffered in memory. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { user, denied } = await adminOr403();
  if (denied) return denied;
  const { id } = await ctx.params;
  const server = await prisma.server.findUnique({ where: { id }, select: { id: true, name: true, slug: true, status: true, archivedPath: true } });
  if (!server) return NextResponse.json({ error: "Server not found" }, { status: 404 });

  let dir: string | null;
  try {
    dir = server.status === "ARCHIVED"
      ? server.archivedPath ? await realArchivedFolder(serversRoot(), server.archivedPath) : null
      : await realServerFolder(serversRoot(), serverFolderName(server));
  } catch {
    return NextResponse.json({ error: "Invalid server folder" }, { status: 400 });
  }
  if (!dir) return NextResponse.json({ error: "This server has no folder on this host" }, { status: 404 });

  await audit(user.id, "server.download", { type: "server", id: server.id }, { name: server.name, slug: server.slug, archived: server.status === "ARCHIVED" });
  const filename = `${serverFolderName(server)}.zip`;
  return new Response(zipDirectoryStream(dir), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
