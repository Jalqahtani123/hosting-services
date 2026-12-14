import path from "node:path";
import { NextResponse } from "next/server";
import { fileStore } from "@/lib/files";
import { guard, errorJson } from "../../guard";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "files");
  if ("error" in g) return g.error;
  const file = new URL(req.url).searchParams.get("path") ?? "";
  try {
    const data = await fileStore(g.server).readBinary(file);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition": `attachment; filename="${encodeURIComponent(path.posix.basename(file))}"`,
        "Content-Length": String(data.length),
      },
    });
  } catch (err) {
    return errorJson(err, 404);
  }
}
