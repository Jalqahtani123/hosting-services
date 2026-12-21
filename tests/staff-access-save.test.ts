import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- mock surface, typed loosely on purpose
  const prisma: Record<string, any> = {
    user: { findUniqueOrThrow: vi.fn(), update: vi.fn(async () => ({})) },
    server: { findMany: vi.fn() },
  };
  return { prisma, audit: vi.fn(async () => undefined) };
});

vi.mock("@/lib/prisma", () => ({ prisma: m.prisma }));
vi.mock("@/lib/session", () => ({ requireAdmin: async () => ({ id: "admin1", role: "ADMIN" }), requireUser: vi.fn(), isStaff: () => true }));
vi.mock("@/lib/audit", () => ({ audit: m.audit }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/mail", () => ({ sendMail: vi.fn() }));
vi.mock("@/lib/reset", () => ({ createResetLink: vi.fn() }));
vi.mock("@/lib/discord-dm", () => ({ sendDiscordDm: vi.fn(), discordDmConfigured: () => false }));
vi.mock("@/lib/server-removal", () => ({ removeServerForDeletion: vi.fn() }));
vi.mock("@/lib/servers", () => ({ suspendServer: vi.fn() }));
vi.mock("@/lib/request-origin", () => ({ requestOrigin: async () => "http://localhost" }));

import { updateStaffPermissionsAction } from "@/actions/admin/users";

beforeEach(() => {
  m.prisma.user.update.mockClear();
  m.audit.mockClear();
  m.prisma.user.findUniqueOrThrow.mockResolvedValue({ id: "s1", role: "STAFF", staffTitle: null, staffPermissions: { presetName: "CUSTOM" }, serverAccessMode: "SELECTED", allowedServerIds: ["live1", "deleted1"] });
});

describe("updateStaffPermissionsAction with approved servers", () => {
  it("saves even when a previously approved server was deleted: the stale id is dropped, never blocks the save", async () => {
    m.prisma.server.findMany.mockResolvedValue([{ id: "live1" }]);
    const r = await updateStaffPermissionsAction("s1", "DEVELOPER", {}, undefined, { serverAccessMode: "SELECTED", allowedServerIds: ["live1", "deleted1"] });
    expect(r.ok).toBe(true);
    const data = m.prisma.user.update.mock.calls[0][0].data;
    expect(data.serverAccessMode).toBe("SELECTED");
    expect(data.allowedServerIds).toEqual(["live1"]);
    expect(data.staffPermissions.presetName).toBe("DEVELOPER");
    expect(m.audit).toHaveBeenCalledWith("admin1", "staff.permissions", { type: "user", id: "s1" }, expect.objectContaining({ diff: expect.anything() }));
  });

  it("keeps SELECTED with an empty list when every approved server is gone", async () => {
    m.prisma.server.findMany.mockResolvedValue([]);
    const r = await updateStaffPermissionsAction("s1", "SUPPORT", {}, undefined, { serverAccessMode: "SELECTED", allowedServerIds: ["deleted1"] });
    expect(r.ok).toBe(true);
    expect(m.prisma.user.update.mock.calls[0][0].data.allowedServerIds).toEqual([]);
  });

  it("refuses non-staff targets and still never grants ADMIN", async () => {
    m.prisma.user.findUniqueOrThrow.mockResolvedValue({ id: "u9", role: "USER", staffPermissions: null });
    const r = await updateStaffPermissionsAction("u9", "ADMIN", {});
    expect(r.ok).toBe(false);
    expect(m.prisma.user.update).not.toHaveBeenCalled();
  });
});
