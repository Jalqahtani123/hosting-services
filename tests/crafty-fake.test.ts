import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/** Exercises src/lib/crafty.ts end to end against e2e/fake-crafty.mjs (a stand-in for a real Crafty instance). */
let child: ChildProcess;
let dir: string;
let port: number;

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const p = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(p));
    });
  });
}

beforeAll(async () => {
  port = await freePort();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "fake-crafty-test-"));
  child = spawn(process.execPath, ["e2e/fake-crafty.mjs"], { env: { ...process.env, FAKE_CRAFTY_PORT: String(port), CRAFTY_API_TOKEN: "t0ken", FAKE_CRAFTY_DIR: dir, FAKE_CRAFTY_SEED: "1" }, stdio: "pipe" });
  await new Promise<void>((resolve, reject) => {
    child.stdout!.on("data", (d) => String(d).includes("listening") && resolve());
    child.on("error", reject);
    child.stderr!.on("data", (d) => console.error(String(d)));
    setTimeout(() => reject(new Error("fake crafty did not start")), 5000);
  });
  process.env.CRAFTY_URL = `http://127.0.0.1:${port}`;
  process.env.CRAFTY_API_TOKEN = "t0ken";
});

afterAll(() => {
  child?.kill();
  delete process.env.CRAFTY_URL;
  delete process.env.CRAFTY_API_TOKEN;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("crafty client vs fake Crafty", () => {
  it("lists seeded owner servers and reports configured", async () => {
    const c = await import("@/lib/crafty");
    expect(c.craftyConfigured()).toBe(true);
    const fleet = await c.listCraftyServers();
    expect(fleet.mode).toBe("live");
    expect(fleet.servers.map((s) => s.name).sort()).toEqual(["Lobby", "Velocity"]);
    expect(fleet.servers.find((s) => s.name === "Velocity")?.port).toBe(25565);
  });

  it("rejects a bad token with a clear error", async () => {
    const c = await import("@/lib/crafty");
    process.env.CRAFTY_API_TOKEN = "wrong";
    try {
      const fleet = await c.listCraftyServers();
      expect(fleet.error).toMatch(/token/i);
    } finally {
      process.env.CRAFTY_API_TOKEN = "t0ken";
    }
  });

  it("provisions a dedicated server, controls it, edits files and backs up", async () => {
    const c = await import("@/lib/crafty");
    const id = await c.createDedicatedCraftyServer({ serverId: "abcdef1234567890", name: "Test", subdomain: "tst", port: 25601, bedrockPort: 19161, ramGb: 4, software: "PAPER", version: "1.21.4" });
    expect(id).toBeTruthy();

    const stats = await c.getCraftyServerStats(id);
    expect(stats.running).toBe(true);
    expect(stats.memMaxMb).toBe(4096);

    // server.properties and eula were written
    expect(await c.craftyReadFile(id, "/server.properties")).toContain("server-port=25601");
    expect(await c.craftyReadFile(id, "/eula.txt")).toContain("eula=true");

    // port + RAM update
    await c.updateCraftyServerConfig(id, { ramGb: 8, port: 25602 });
    expect(await c.craftyReadFile(id, "/server.properties")).toContain("server-port=25602");
    expect((await c.getCraftyServerStats(id)).memMaxMb).toBe(8192);

    // power + console + logs
    await c.sendCraftyPowerAction(id, "stop_server");
    expect((await c.getCraftyServerStats(id)).running).toBe(false);
    await c.sendCraftyPowerAction(id, "start_server");
    await c.sendCraftyConsoleCommand(id, "say hello");
    expect((await c.getCraftyServerLogs(id)).join("\n")).toContain("hello");

    // files
    await c.craftyMkdir(id, "/", "plugins");
    await c.craftyUploadFile(id, "/plugins", "a.jar", Buffer.from([0, 1, 2, 255]));
    await c.craftyWriteFile(id, "/plugins/config.yml", "a: 1\n");
    const list = await c.craftyListFiles(id, "/plugins");
    expect(list.map((f) => f.name).sort()).toEqual(["a.jar", "config.yml"]);
    expect(fs.readFileSync(path.join(dir, id, "plugins", "a.jar"))).toEqual(Buffer.from([0, 1, 2, 255]));
    await c.craftyRenameFile(id, "/plugins/config.yml", "/plugins/config2.yml");
    await c.craftyDeleteFiles(id, ["/plugins/a.jar"]);
    expect((await c.craftyListFiles(id, "/plugins")).map((f) => f.name)).toEqual(["config2.yml"]);
    await expect(c.craftyReadFile(id, "/../../etc/passwd")).rejects.toThrow(/escapes/);
    await expect(c.craftyDeleteFiles(id, ["/"])).rejects.toThrow();

    // backups
    await c.craftyTriggerBackup(id);
    const backups = await c.craftyListBackups(id);
    expect(backups).toHaveLength(1);
    await c.craftyDeleteFiles(id, ["/plugins"]);
    await c.craftyRestoreBackup(id, backups[0].id);
    expect((await c.craftyListFiles(id, "/plugins")).map((f) => f.name)).toEqual(["config2.yml"]);

    // delete
    await c.deleteCraftyServer(id);
    await expect(c.getCraftyServer(id)).rejects.toThrow(/not found/i);
  }, 30_000);
});
