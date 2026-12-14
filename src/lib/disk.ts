import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const g = globalThis as unknown as { __duCache?: Map<string, { at: number; mb: number }> };

/** Folder size in MB via `du -sk`, cached for 60 s so telemetry polling stays cheap. */
export async function folderSizeMb(dir: string, maxAgeMs = 60_000): Promise<number | null> {
  const cache = (g.__duCache ??= new Map());
  const hit = cache.get(dir);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.mb;
  try {
    const { stdout } = await run("du", ["-sk", dir], { timeout: 20_000 });
    const mb = Math.round(Number(stdout.split(/\s+/)[0]) / 1024);
    cache.set(dir, { at: Date.now(), mb });
    return mb;
  } catch {
    return null;
  }
}
