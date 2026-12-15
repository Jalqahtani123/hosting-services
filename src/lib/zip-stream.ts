import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Relative paths of the regular files and directories under `root`, depth-first. Symlinks (and FIFOs, sockets, devices)
 * are skipped without being followed, and names containing a line break are skipped because `zip -@` reads one name
 * per line. Exported for the unit tests.
 */
export async function* zipEntries(root: string, rel = ""): AsyncGenerator<string> {
  const dir = await fs.opendir(rel ? path.join(root, rel) : root);
  for await (const d of dir) {
    if (/[\r\n]/.test(d.name)) continue;
    const p = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) {
      yield p;
      yield* zipEntries(root, p);
    } else if (d.isFile()) {
      yield p;
    }
  }
}

/**
 * Streams a ZIP of a directory's contents (no buffering: the `zip` binary writes to stdout and the bytes are piped
 * straight to the response). The process is killed when the client goes away. `dir` must already be a validated path.
 * The file list is built here with lstat semantics and fed to `zip -@` (no `-r`), so a symlink a customer planted in their
 * folder is never followed: host files or another customer's folder can't end up in the archive. (`zip -y` would store
 * links, but Info-ZIP refuses it when writing to a pipe.) No shell is involved and names are never parsed as options.
 */
export function zipDirectoryStream(dir: string): ReadableStream<Uint8Array> {
  const child = spawn("zip", ["-q", "-", "-@"], { cwd: dir, stdio: ["pipe", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (c: Buffer) => {
    if (stderr.length < 2000) stderr += c.toString();
  });
  // The client may disconnect mid-listing (child killed): stdin write errors are expected then.
  child.stdin.on("error", () => undefined);
  void (async () => {
    try {
      for await (const name of zipEntries(dir)) {
        if (child.killed || child.stdin.destroyed) return;
        if (!child.stdin.write(`${name}\n`)) await Promise.race([once(child.stdin, "drain"), once(child, "close")]).catch(() => undefined);
      }
    } catch (err) {
      stderr += `listing failed: ${err instanceof Error ? err.message : String(err)}`;
      child.kill("SIGKILL");
      return;
    }
    child.stdin.end();
  })();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      child.stdout.on("data", (chunk: Buffer) => {
        controller.enqueue(new Uint8Array(chunk));
        // Backpressure: pause the child until the consumer pulls again.
        if (controller.desiredSize !== null && controller.desiredSize <= 0) child.stdout.pause();
      });
      child.stdout.on("end", () => undefined);
      child.on("error", (err) => controller.error(err));
      child.on("close", (code) => {
        // zip exits 12 when the directory is empty ("nothing to do").
        if (code === 0 || code === 12) controller.close();
        else controller.error(new Error(`zip exited with ${code}: ${stderr.trim()}`));
      });
    },
    pull() {
      child.stdout.resume();
    },
    cancel() {
      child.kill("SIGKILL");
    },
  });
}
