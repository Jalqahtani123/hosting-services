import { spawn } from "node:child_process";

/**
 * Streams a ZIP of a directory's contents (no buffering: the `zip` binary writes to stdout and the bytes are piped
 * straight to the response). The process is killed when the client goes away. `dir` must already be a validated path.
 */
export function zipDirectoryStream(dir: string): ReadableStream<Uint8Array> {
  const child = spawn("zip", ["-r", "-q", "-", "."], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (c: Buffer) => {
    if (stderr.length < 2000) stderr += c.toString();
  });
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
        // zip exits 12 when the directory is empty ("nothing to do") — still a valid, empty archive stream.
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
