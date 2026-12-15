import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const destroy = vi.fn(async () => undefined);
const deleteRow = vi.fn(async () => ({}));
vi.mock("@/lib/prisma", () => ({
  prisma: { server: { findUnique: vi.fn(async () => ({ id: "s1", provisioner: "DOCKER", node: null, preset: null })), delete: (...a: unknown[]) => (deleteRow as (...x: unknown[]) => unknown)(...a) } },
}));
vi.mock("@/lib/dns", () => ({ removeServerDns: vi.fn(async () => undefined) }));
vi.mock("@/lib/provisioner", () => ({ getProvisioner: () => ({ destroy }), usesLocalFiles: (k: string) => k === "DOCKER" || k === "MOCK" }));

import { removeServerForDeletion } from "@/lib/server-removal";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "removal-test-"));
  process.env.SERVERS_DATA_DIR = root;
  destroy.mockClear();
  deleteRow.mockClear();
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  delete process.env.SERVERS_DATA_DIR;
});

const row = (o: Record<string, unknown>) => ({ id: "s1", name: "World", slug: "my_world", provisioner: "DOCKER", containerId: "abc", craftyId: null, pterodactylId: null, dnsARecordId: null, dnsSrvRecordId: null, ...o }) as never;

describe("removeServerForDeletion archives instead of destroying data", () => {
  it("moves customer_<slug> into _archived and deletes the row", async () => {
    fs.mkdirSync(path.join(root, "customer_my_world"));
    fs.writeFileSync(path.join(root, "customer_my_world", "level.dat"), "data");
    const report = await removeServerForDeletion(row({}));
    expect(report.deleted).toBe(true);
    expect(report.errors).toEqual([]);
    expect(destroy).toHaveBeenCalledOnce();
    expect(report.archivedPath).toMatch(/_archived[\\/]customer_my_world_\d{4}-\d{2}-\d{2}$/);
    expect(fs.existsSync(path.join(root, "customer_my_world"))).toBe(false);
    expect(fs.readFileSync(path.join(report.archivedPath!, "level.dat"), "utf8")).toBe("data");
    expect(deleteRow).toHaveBeenCalledOnce();
  });
  it("archives legacy id-named folders too", async () => {
    fs.mkdirSync(path.join(root, "s1"));
    const report = await removeServerForDeletion(row({ slug: null }));
    expect(report.archivedPath).toMatch(/_archived[\\/]s1_\d{4}-\d{2}-\d{2}$/);
  });
  it("tolerates servers without a folder", async () => {
    const report = await removeServerForDeletion(row({ containerId: null }));
    expect(report.deleted).toBe(true);
    expect(report.archivedPath).toBeNull();
  });
});
