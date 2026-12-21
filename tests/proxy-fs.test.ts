import { describe, expect, it, vi, afterEach } from "vitest";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import { readIfExists, writeProxyFiles } from "@/lib/proxy-fs";

async function tmp() {
  return fs.mkdtemp(path.join(os.tmpdir(), "proxyfs-"));
}

afterEach(() => vi.restoreAllMocks());

describe("readIfExists", () => {
  it("returns null only for ENOENT", async () => {
    const dir = await tmp();
    expect(await readIfExists(path.join(dir, "nope"))).toBeNull();
  });

  it("returns the file content when present", async () => {
    const dir = await tmp();
    await fs.writeFile(path.join(dir, "a"), "x");
    expect(await readIfExists(path.join(dir, "a"))).toBe("x");
  });

  it.each(["EACCES", "EIO"])("fails loudly on %s", async (code) => {
    vi.spyOn(fs, "readFile").mockRejectedValueOnce(Object.assign(new Error(code), { code }));
    await expect(readIfExists("/x")).rejects.toThrow(code);
  });
});

describe("writeProxyFiles forwarding.secret", () => {
  it("creates the secret with mode 0600", async () => {
    const dir = await tmp();
    await writeProxyFiles(dir, [{ path: "forwarding.secret", content: "new\n" }]);
    expect(await fs.readFile(path.join(dir, "forwarding.secret"), "utf8")).toBe("new\n");
    expect((await fs.stat(path.join(dir, "forwarding.secret"))).mode & 0o777).toBe(0o600);
  });

  it("leaves an existing secret intact on EEXIST", async () => {
    const dir = await tmp();
    await fs.writeFile(path.join(dir, "forwarding.secret"), "keep\n");
    await writeProxyFiles(dir, [{ path: "forwarding.secret", content: "overwrite\n" }]);
    expect(await fs.readFile(path.join(dir, "forwarding.secret"), "utf8")).toBe("keep\n");
  });

  it.each(["EACCES", "EIO"])("fails loudly on %s", async (code) => {
    vi.spyOn(fs, "writeFile").mockRejectedValueOnce(Object.assign(new Error(code), { code }));
    await expect(writeProxyFiles("/x", [{ path: "forwarding.secret", content: "s" }])).rejects.toThrow(code);
  });

  it("still patches ordinary config files", async () => {
    const dir = await tmp();
    await fs.writeFile(path.join(dir, "velocity.toml"), "old");
    await writeProxyFiles(dir, [{ path: "velocity.toml", content: "patched" }]);
    expect(await fs.readFile(path.join(dir, "velocity.toml"), "utf8")).toBe("patched");
  });
});
