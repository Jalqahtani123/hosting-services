import { promises as fs } from "fs";
import path from "path";
import { VELOCITY_SECRET_FILE, type ProxyFile } from "./proxy-config";

function code(e: unknown): string | undefined {
  return (e as NodeJS.ErrnoException | null)?.code;
}

/** Reads a file; only ENOENT counts as "missing". EACCES / EIO / etc. propagate so we never overwrite a file we couldn't read. */
export async function readIfExists(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch (e) {
    if (code(e) === "ENOENT") return null;
    throw e;
  }
}

/**
 * Writes planned proxy files. The forwarding secret is created exclusively (`wx`): if it already exists (EEXIST, e.g. a race
 * with another provision) it is left untouched. Every other error is thrown. Config files are plain writes (they are patched copies).
 */
export async function writeProxyFiles(dir: string, files: ProxyFile[]): Promise<void> {
  for (const f of files) {
    const target = path.join(dir, f.path);
    if (f.path === VELOCITY_SECRET_FILE) {
      try {
        await fs.writeFile(target, f.content, { mode: 0o600, flag: "wx" });
      } catch (e) {
        if (code(e) !== "EEXIST") throw e;
      }
    } else {
      await fs.writeFile(target, f.content, { mode: 0o644 });
    }
  }
}
