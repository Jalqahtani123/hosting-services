import { beforeEach, describe, expect, it, vi } from "vitest";

const { findFirst, findMany } = vi.hoisted(() => ({ findFirst: vi.fn(), findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { node: { findFirst }, uptimeDay: { findMany } } }));
vi.mock("@/lib/settings", () => ({ getSettings: vi.fn(), toPublicSettings: vi.fn() }));
vi.mock("@/lib/capacity", () => ({ getCapacity: vi.fn() }));
vi.mock("@/lib/plan-config-server", () => ({ getPackages: vi.fn(), getPlanConfig: vi.fn() }));
vi.mock("@/lib/sandbox-mode", () => ({ isDemoActive: vi.fn() }));
vi.mock("@/lib/gateways", () => ({ availableGateways: vi.fn() }));
vi.mock("@/lib/provisioner/docker", () => ({ dockerPing: vi.fn() }));

import { getHosting } from "@/lib/store-data";

const rowAgo = (ago: number) => ({ day: new Date(Date.UTC(2026, 5, 30) - ago * 86_400_000), upMinutes: 1440, totalMinutes: 1440 });
const NOW = new Date("2026-06-30T09:00:00Z");

beforeEach(() => {
  findFirst.mockReset();
  findMany.mockReset().mockResolvedValue([]);
});

describe("getHosting", () => {
  it.each(["", "   ", "Local", "local ", " LOCAL"])("hides the placeholder region %j (and returns null with no uptime either)", async (region) => {
    findFirst.mockResolvedValue({ id: "n1", region });
    expect(await getHosting(NOW)).toBeNull();
  });
  it.each(["", "Local", " local "])("keeps the measured uptime when the region %j is unset", async (region) => {
    findFirst.mockResolvedValue({ id: "n1", region });
    findMany.mockResolvedValue(Array.from({ length: 14 }, (_, i) => rowAgo(i)));
    expect(await getHosting(NOW)).toEqual({ region: null, uptime: { pct: 100, days: 14 } });
  });
  it("returns the trimmed region of a real node", async () => {
    findFirst.mockResolvedValue({ id: "n1", region: " Doha, Qatar " });
    expect(await getHosting(NOW)).toEqual({ region: "Doha, Qatar", uptime: null });
  });
  it("returns null with no ONLINE node and orders ties deterministically", async () => {
    findFirst.mockResolvedValue(null);
    expect(await getHosting(NOW)).toBeNull();
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { status: "ONLINE" }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }));
  });
  it("summarizes uptime over the calendar span and reads only that node's last 30 days", async () => {
    findFirst.mockResolvedValue({ id: "n1", region: "Doha, Qatar" });
    findMany.mockResolvedValue([19, 17, 15, 13, 11, 9, 7, 5, 3, 0].map(rowAgo));
    expect(await getHosting(NOW)).toEqual({ region: "Doha, Qatar", uptime: { pct: 100, days: 20 } });
    expect(findMany).toHaveBeenCalledWith({
      where: { nodeId: "n1", day: { gte: new Date(Date.UTC(2026, 5, 1)) } },
      select: { day: true, upMinutes: true, totalMinutes: true },
    });
  });
});
