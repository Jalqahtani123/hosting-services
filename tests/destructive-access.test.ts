import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const server = { id: "srv1", ownerId: "owner1", status: "RUNNING", billingState: "ACTIVE" };
let subUser: Record<string, boolean> | null = null;

vi.mock("@/lib/prisma", () => ({
  prisma: {
    server: { findUnique: vi.fn(async () => server) },
    subUser: { findFirst: vi.fn(async () => subUser) },
  },
}));
vi.mock("@/lib/session", () => ({ isStaff: (u: { role: string } | null) => u?.role === "STAFF" || u?.role === "ADMIN" }));

import { getServerAccess } from "@/lib/access";
import { isReservedAccountEmail, TOMBSTONE_LOCK, DELETED_ACCOUNT_EMAIL } from "@/lib/account-deletion";
import { zipDirectoryStream } from "@/lib/zip-stream";

const staff = (perms: Record<string, boolean>) =>
  ({ id: "staff1", email: "s@example.com", role: "STAFF", isActive: true, serverAccessMode: "ALL", allowedServerIds: [], staffPermissions: { presetName: "CUSTOM", ...perms } }) as never;

describe("destructive tools (wipe / reinstall / world reset) never reach staff", () => {
  it("staff with every server flag still get destructive=false", async () => {
    const a = await getServerAccess("srv1", staff({ canViewAllServers: true, canEditServerFiles: true, canEditServerProperties: true, canPowerServers: true }));
    expect(a?.perms.files).toBe(true);
    expect(a?.perms.properties).toBe(true);
    expect(a?.perms.destructive).toBe(false);
  });

  it("the owner and the Admin keep destructive=true", async () => {
    expect((await getServerAccess("srv1", { id: "owner1", email: "o@example.com", role: "USER" } as never))?.perms.destructive).toBe(true);
    expect((await getServerAccess("srv1", { id: "admin1", email: "a@example.com", role: "ADMIN" } as never))?.perms.destructive).toBe(true);
  });

  it("panel sub-users keep their existing tools (still gated by files / settings)", async () => {
    subUser = { canConsole: false, canFiles: true, canPower: false, canBackups: false, canSettings: false };
    const a = await getServerAccess("srv1", { id: "sub1", email: "sub@example.com", role: "USER" } as never);
    expect(a?.perms.files).toBe(true);
    expect(a?.perms.destructive).toBe(true);
    subUser = null;
  });

  it("a staff member holding only a split flag (e.g. Manage players) can open the assigned panel", async () => {
    const a = await getServerAccess("srv1", staff({ canManagePlayers: true, canSendConsoleCommands: false }));
    expect(a?.perms.players).toBe(true);
    expect(a?.perms.console).toBe(false);
  });

  it("staff without any server flag are still refused", async () => {
    expect(await getServerAccess("srv1", staff({ canViewTickets: true }))).toBeNull();
  });
});

describe("deleted-account tombstone", () => {
  it("the tombstone address and the .invalid TLD cannot be registered", () => {
    expect(isReservedAccountEmail(DELETED_ACCOUNT_EMAIL)).toBe(true);
    expect(isReservedAccountEmail(" Deleted-Accounts@Deleted.Invalid ")).toBe(true);
    expect(isReservedAccountEmail("someone@foo.invalid")).toBe(true);
    expect(isReservedAccountEmail("player@example.com")).toBe(false);
  });

  it("the lock always strips the password and disables the account", () => {
    expect(TOMBSTONE_LOCK).toMatchObject({ passwordHash: null, isActive: false, status: "SUSPENDED", role: "USER" });
  });
});

let hasZip = true;
try {
  execFileSync("zip", ["-v"], { stdio: "ignore" });
  execFileSync("unzip", ["-v"], { stdio: "ignore" });
} catch {
  hasZip = false;
}

describe.skipIf(!hasZip)("ZIP download is symlink-safe", () => {
  let root: string;
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "zip-test-"));
    fs.mkdirSync(path.join(root, "server"));
    fs.writeFileSync(path.join(root, "secret.txt"), "HOST-SECRET");
    fs.writeFileSync(path.join(root, "server", "level.dat"), "world");
    fs.symlinkSync(path.join(root, "secret.txt"), path.join(root, "server", "link.txt"));
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it("leaves a planted symlink (file or directory) out of the archive instead of following it", async () => {
    fs.symlinkSync(root, path.join(root, "server", "escape"));
    const chunks: Uint8Array[] = [];
    const reader = zipDirectoryStream(path.join(root, "server")).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const zipPath = path.join(root, "out.zip");
    fs.writeFileSync(zipPath, Buffer.concat(chunks));
    const listing = execFileSync("unzip", ["-Z1", zipPath]).toString().split("\n").filter(Boolean);
    expect(listing).toEqual(["level.dat"]);
    expect(execFileSync("unzip", ["-p", zipPath, "level.dat"]).toString()).toBe("world");
    expect(Buffer.concat(chunks).toString("latin1")).not.toContain("HOST-SECRET");
  });
});
