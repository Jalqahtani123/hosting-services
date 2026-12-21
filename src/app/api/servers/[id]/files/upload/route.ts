import { logActivity } from "@/lib/activity";
import { NextResponse } from "next/server";
import { fileStore } from "@/lib/files";
import { guard, errorJson } from "../../guard";
import { ZIP_MAX_ENTRIES } from "@/lib/dnd-helpers";
import { ZipError } from "@/lib/zip-extract";
import { UploadError, maxUploadBytes, placeUpload } from "@/lib/upload-place";

export const dynamic = "force-dynamic";

/** Multipart overhead allowed on top of the size limit before the body is even read. */
const ENVELOPE_BYTES = 2 * 1024 * 1024;

function tooLarge(limit: number, what = "This upload") {
  return NextResponse.json({ error: `${what} exceeds the ${Math.round(limit / 1024 / 1024)} MB limit` }, { status: 413 });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "files");
  if ("error" in g) return g.error;
  try {
    const limit = maxUploadBytes();
    const declared = Number(req.headers.get("content-length") ?? 0);
    if (declared > limit + ENVELOPE_BYTES) return tooLarge(limit);
    const form = await req.formData();
    const dir = String(form.get("dir") ?? "/");
    const extract = form.get("extract") === "true";
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    if (!files.length) return NextResponse.json({ error: "No files received" }, { status: 400 });
    if (files.length > ZIP_MAX_ENTRIES) return NextResponse.json({ error: `Upload at most ${ZIP_MAX_ENTRIES} files at once` }, { status: 400 });
    // Folder drops send each file's path inside the dropped folder, parallel to `files`.
    const rels = form.getAll("paths").map(String);
    const store = fileStore(g.server);
    const made = new Set<string>();
    const seen = new Map<string, Set<string>>();
    const placed: string[] = [];
    const overwritten: string[] = [];
    for (const [i, file] of files.entries()) {
      if (file.size > limit) return tooLarge(limit, file.name);
      const r = await placeUpload(store, g.server, { dir, name: file.name, rel: rels[i], extract, source: { data: Buffer.from(await file.arrayBuffer()) }, made, seen });
      placed.push(...r.placed);
      overwritten.push(...r.overwritten);
    }
    await logActivity(id, g.user.id, "file.upload", `${files.map((f) => f.name).join(", ")} → ${dir}${overwritten.length ? ` (replaced ${overwritten.length})` : ""}`);
    return NextResponse.json({ ok: true, count: files.length, placed, overwritten });
  } catch (err) {
    if (err instanceof ZipError || err instanceof UploadError) return NextResponse.json({ error: err.message }, { status: err instanceof UploadError ? err.status : 400 });
    return errorJson(err);
  }
}
