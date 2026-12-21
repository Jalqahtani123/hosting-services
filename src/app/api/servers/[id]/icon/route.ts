import { NextResponse } from "next/server";
import { fileStore } from "@/lib/files";
import { getSessionUser } from "@/lib/session";
import { getServerAccess } from "@/lib/access";
import { isValidServerIconPng } from "@/lib/dnd-helpers";
import { logActivity } from "@/lib/activity";
import { guard, errorJson } from "../guard";

export const dynamic = "force-dynamic";

/**
 * The server's 64×64 server-icon.png for anyone with access. When no icon is set we answer 204 (not 404):
 * the <img> still falls back to initials, without browsers logging a console error on every page view.
 */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const access = await getServerAccess(id, user);
  if (!access) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const data = await fileStore(access.server).readBinary("/server-icon.png");
    return new NextResponse(new Uint8Array(data), { headers: { "Content-Type": "image/png", "Cache-Control": "private, no-cache" } });
  } catch {
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "private, no-cache" } });
  }
}

/** Sets server-icon.png from the 64x64 PNG the browser made. Anything that is not exactly a 64x64 PNG is refused. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "files");
  if ("error" in g) return g.error;
  try {
    const file = (await req.formData()).get("icon");
    if (!(file instanceof File)) return NextResponse.json({ error: "No image received" }, { status: 400 });
    const data = Buffer.from(await file.arrayBuffer());
    if (!isValidServerIconPng(data)) return NextResponse.json({ error: "The icon must be a 64x64 PNG" }, { status: 400 });
    await fileStore(g.server).upload("/", "server-icon.png", data, false);
    await logActivity(id, g.user.id, "file.upload", "server-icon.png → /");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorJson(err);
  }
}
