import { logActivity } from "@/lib/activity";
import { NextResponse } from "next/server";
import { fileStore } from "@/lib/files";
import { guard, errorJson } from "../../guard";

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
    const store = fileStore(g.server);
    for (const file of files) {
      if (file.size > MAX_UPLOAD) return NextResponse.json({ error: `${file.name} exceeds the ${MAX_UPLOAD / 1024 / 1024} MB limit` }, { status: 413 });
      await store.upload(dir, file.name, Buffer.from(await file.arrayBuffer()), extract);
    }
    await logActivity(id, g.user.id, "file.upload", `${files.map((f) => f.name).join(", ")} → ${dir}`);
    return NextResponse.json({ ok: true, count: files.length });
  } catch (err) {
    return errorJson(err);
  }
}
