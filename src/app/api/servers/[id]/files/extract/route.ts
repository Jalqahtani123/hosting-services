import { NextResponse } from "next/server";
import { logActivity } from "@/lib/activity";
import { fileStore, normalizeRel } from "@/lib/files";
import { guardServerProperties, isServerPropertiesPath } from "@/lib/port-lock";
import { ZIP_MAX_TOTAL_BYTES } from "@/lib/dnd-helpers";
import { ZipError, extractZipToStore } from "@/lib/zip-extract";
import { guard, errorJson } from "../../guard";

export const dynamic = "force-dynamic";

/** Unpacks a .zip that is already on the server into its own folder (one click after an upload). Needs the files permission. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "files");
  if ("error" in g) return g.error;
  try {
    const body = (await req.json().catch(() => null)) as { path?: unknown; deleteZip?: unknown } | null;
    if (!body || typeof body.path !== "string" || !body.path.toLowerCase().endsWith(".zip")) return NextResponse.json({ error: "Choose a .zip file to extract" }, { status: 400 });
    const file = normalizeRel(body.path);
    if (file.split("/").includes("..")) return NextResponse.json({ error: "Invalid path" }, { status: 400 });
    const slash = file.lastIndexOf("/");
    const dir = slash <= 0 ? "/" : file.slice(0, slash);
    const store = fileStore(g.server);
    // Size check from the listing first: the whole archive is read into memory.
    const entry = (await store.list(dir)).find((f) => !f.isDir && f.name === file.slice(slash + 1));
    if (!entry) return NextResponse.json({ error: "That file was not found" }, { status: 404 });
    if (entry.size > ZIP_MAX_TOTAL_BYTES) return NextResponse.json({ error: "That .zip is larger than 1 GB and can't be extracted here" }, { status: 413 });
    const zip = await store.readBinary(file);
    const count = await extractZipToStore(store, dir, zip, (rel, data) =>
      isServerPropertiesPath(`${dir === "/" ? "" : dir}/${rel}`) ? Buffer.from(guardServerProperties(data.toString("utf8"), g.server), "utf8") : data,
    );
    if (body.deleteZip === true) await store.remove([file]);
    await logActivity(id, g.user.id, "file.extract", `${file} (${count} files)`);
    return NextResponse.json({ ok: true, count });
  } catch (err) {
    if (err instanceof ZipError) return NextResponse.json({ error: err.message }, { status: 400 });
    return errorJson(err);
  }
}
