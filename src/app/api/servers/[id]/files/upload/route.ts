import { logActivity } from "@/lib/activity";
import { NextResponse } from "next/server";
import { fileStore } from "@/lib/files";
import { guard, errorJson } from "../../guard";
import { guardServerProperties, isServerPropertiesPath } from "@/lib/port-lock";
import { ZIP_MAX_ENTRIES, safeRelativePath } from "@/lib/dnd-helpers";
import { ZipError, extractZipToStore } from "@/lib/zip-extract";

export const dynamic = "force-dynamic";

const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_MB ?? 512) * 1024 * 1024;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(id, "files");
  if ("error" in g) return g.error;
  try {
    const form = await req.formData();
    const dir = String(form.get("dir") ?? "/");
    const extract = form.get("extract") === "true";
    const files = form.getAll("files").filter((f): f is File => f instanceof File);
    if (!files.length) return NextResponse.json({ error: "No files received" }, { status: 400 });
    if (files.length > ZIP_MAX_ENTRIES) return NextResponse.json({ error: `Upload at most ${ZIP_MAX_ENTRIES} files at once` }, { status: 400 });
    // Folder drops send each file's path inside the dropped folder, parallel to `files`.
    const rels = form.getAll("paths").map(String);
    const store = fileStore(g.server);
    const base = dir === "/" ? "" : dir;
    const made = new Set<string>();
    for (const [i, file] of files.entries()) {
      if (file.size > MAX_UPLOAD) return NextResponse.json({ error: `${file.name} exceeds the ${MAX_UPLOAD / 1024 / 1024} MB limit` }, { status: 413 });
      const rel = rels[i] ? safeRelativePath(rels[i]) : null;
      if (rels[i] && !rel) return NextResponse.json({ error: "Invalid file path" }, { status: 400 });
      const slash = rel ? rel.lastIndexOf("/") : -1;
      const name = rel ? rel.slice(slash + 1) : file.name;
      const sub = rel && slash >= 0 ? rel.slice(0, slash) : "";
      let data = Buffer.from(await file.arrayBuffer());
      if (extract && name.toLowerCase().endsWith(".zip")) {
        await extractZipToStore(store, `${base}${sub ? "/" + sub : ""}` || "/", data, (r, d) =>
          isServerPropertiesPath(`${base}${sub ? "/" + sub : ""}/${r}`) ? Buffer.from(guardServerProperties(d.toString("utf8"), g.server), "utf8") : d,
        );
        continue;
      }
      let acc = base;
      for (const seg of sub ? sub.split("/") : []) {
        const parent = acc || "/";
        acc += "/" + seg;
        if (!made.has(acc)) {
          made.add(acc);
          await store.mkdir(parent, seg).catch(() => undefined);
        }
      }
      // A server.properties dropped into the root gets the same port lock and player cap as the editor.
      if (isServerPropertiesPath(`${acc || ""}/${name}`)) data = Buffer.from(guardServerProperties(data.toString("utf8"), g.server), "utf8");
      await store.upload(acc || "/", name, data, false);
    }
    await logActivity(id, g.user.id, "file.upload", `${files.map((f) => f.name).join(", ")} → ${dir}`);
    return NextResponse.json({ ok: true, count: files.length });
  } catch (err) {
    if (err instanceof ZipError) return NextResponse.json({ error: err.message }, { status: 400 });
    return errorJson(err);
  }
}
