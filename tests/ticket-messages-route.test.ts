import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  staff: false,
  perms: {} as Record<string, boolean>,
  ticket: { userId: "owner", category: "SUPPORT", status: "OPEN" } as Record<string, unknown> | null,
  where: undefined as unknown,
}));

vi.mock("@/lib/session", () => ({ getSessionUser: async () => m.user, isStaff: () => m.staff }));
vi.mock("@/lib/rbac", () => ({ getEffectivePermissions: () => m.perms }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    ticket: { findUnique: async () => m.ticket },
    ticketMessage: {
      findMany: async (args: { where: unknown }) => {
        m.where = args.where;
        return [{ id: "m1", body: "hi", isStaff: false, createdAt: new Date("2026-01-01T00:00:05Z"), author: { name: "Cust", email: "c@example.com" } }];
      },
    },
  },
}));

import { GET } from "@/app/api/tickets/[id]/messages/route";

const call = (id = "7", qs = "") => GET(new Request(`http://localhost/api/tickets/${id}/messages${qs}`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  m.user = { id: "owner", role: "USER" };
  m.staff = false;
  m.perms = {};
  m.ticket = { userId: "owner", category: "SUPPORT", status: "OPEN" };
  m.where = undefined;
});

describe("GET /api/tickets/[id]/messages", () => {
  it("401 without a session", async () => {
    m.user = null;
    expect((await call()).status).toBe(401);
  });

  it("the owner gets the messages, the status and no-store caching", async () => {
    const res = await call("7", "?after=2026-01-01T00:00:00.000Z");
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ status: "OPEN", messages: [{ id: "m1", body: "hi", isStaff: false, createdAt: "2026-01-01T00:00:05.000Z", author: "Cust" }] });
    expect(m.where).toEqual({ ticketId: 7, createdAt: { gte: new Date("2026-01-01T00:00:00.000Z") } });
  });

  it("without ?after it loads the whole thread, and a bad ?after is ignored", async () => {
    await call("7");
    expect(m.where).toEqual({ ticketId: 7 });
    await call("7", "?after=not-a-date");
    expect(m.where).toEqual({ ticketId: 7 });
  });

  it("404 for another customer's ticket, an unknown ticket and a junk id", async () => {
    m.user = { id: "stranger", role: "USER" };
    expect((await call()).status).toBe(404);
    m.ticket = null;
    expect((await call()).status).toBe(404);
    expect((await call("abc")).status).toBe(404);
    expect((await call("0")).status).toBe(404);
  });

  it("staff need a ticket permission, and a category-scoped staff member only sees their categories", async () => {
    m.user = { id: "staff1", role: "STAFF" };
    m.staff = true;
    m.perms = {};
    expect((await call()).status).toBe(404);
    m.perms = { canManageGraceHolds: true };
    expect((await call()).status).toBe(404); // SUPPORT ticket, but only WORLD_BACKUP holds are in scope
    m.ticket = { userId: "owner", category: "WORLD_BACKUP", status: "PENDING" };
    const ok = await call();
    expect(ok.status).toBe(200);
    expect((await ok.json()).status).toBe("PENDING");
    m.perms = { canViewTickets: true };
    m.ticket = { userId: "owner", category: "SUPPORT", status: "OPEN" };
    expect((await call()).status).toBe(200);
  });
});

describe("cursor tie safety", () => {
  it("uses an inclusive (>=) cursor so messages sharing the cursor's millisecond are returned again, never skipped", async () => {
    await call("7", "?after=2026-01-01T00:00:05.000Z");
    expect(m.where).toEqual({ ticketId: 7, createdAt: { gte: new Date("2026-01-01T00:00:05.000Z") } });
  });
});
