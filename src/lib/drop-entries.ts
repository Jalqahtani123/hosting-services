import { ZIP_MAX_ENTRIES } from "./dnd-helpers";

export type DroppedFile = { file: File; /** path inside a dropped folder ("world/region/r.0.0.mca"), or null for a plain file */ path: string | null };

type FsEntry = { isFile: boolean; isDirectory: boolean; name: string; file?: (ok: (f: File) => void, err: (e: unknown) => void) => void; createReader?: () => { readEntries: (ok: (e: FsEntry[]) => void, err: (e: unknown) => void) => void } };

async function readAll(dir: FsEntry): Promise<FsEntry[]> {
  const reader = dir.createReader!();
  const all: FsEntry[] = [];
  // readEntries returns at most ~100 entries per call, so keep reading until it comes back empty.
  for (;;) {
    const batch = await new Promise<FsEntry[]>((ok, err) => reader.readEntries(ok, err));
    if (!batch.length) return all;
    all.push(...batch);
  }
}

async function walk(entry: FsEntry, prefix: string, out: DroppedFile[]): Promise<void> {
  if (out.length >= ZIP_MAX_ENTRIES) return;
  if (entry.isFile) {
    const file = await new Promise<File>((ok, err) => entry.file!(ok, err));
    out.push({ file, path: prefix ? `${prefix}/${entry.name}` : null });
  } else if (entry.isDirectory) {
    for (const child of await readAll(entry)) await walk(child, prefix ? `${prefix}/${entry.name}` : entry.name, out);
  }
}

/** Files and whole folders from a drop event (folders are walked with webkitGetAsEntry). Capped at ZIP_MAX_ENTRIES files. */
export async function collectDroppedFiles(dt: DataTransfer): Promise<{ files: DroppedFile[]; truncated: boolean }> {
  const out: DroppedFile[] = [];
  const entries = Array.from(dt.items ?? [])
    .map((i) => (i.kind === "file" && typeof i.webkitGetAsEntry === "function" ? (i.webkitGetAsEntry() as FsEntry | null) : null))
    .filter((e): e is FsEntry => !!e);
  if (entries.length) {
    for (const e of entries) await walk(e, "", out).catch(() => undefined);
  } else {
    for (const f of Array.from(dt.files)) out.push({ file: f, path: null });
  }
  return { files: out.slice(0, ZIP_MAX_ENTRIES), truncated: out.length >= ZIP_MAX_ENTRIES };
}
