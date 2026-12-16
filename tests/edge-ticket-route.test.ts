import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  ticketFindUnique: vi.fn(),
  attachmentCount: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ getSessionUser: m.getSessionUser, isStaff: (u: { role?: string } | null) => u?.role === "STAFF" || u?.role === "ADMIN" }));
vi.mock("@/lib/rbac", () => ({ getEffectivePermissions: () => ({ canReplyTickets: false }) }));
vi.mock("@/lib/prisma", () => ({
  prisma: { ticket: { findUnique: m.ticketFindUnique }, ticketAttachment: { count: m.attachmentCount } },
}));
vi.mock("@/lib/paths", () => ({ uploadsRoot: () => "/nonexistent-uploads-root" }));

import { POST } from "@/app/api/tickets/attachments/route";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

/** A request whose declared content-length is controlled by the test, and whose body is a FormData. */
function upload(opts: { ticketId?: string; files?: number; contentLength?: number } = {}) {
  const form = new FormData();
  if (opts.ticketId !== undefined) form.set("ticketId", opts.ticketId);
  for (let i = 0; i < (opts.files ?? 1); i += 1) form.append("files", new File([PNG], `shot${i}.png`, { type: "image/png" }));
  const headers = new Headers();
  if (opts.contentLength !== undefined) headers.set("content-length", String(opts.contentLength));
  return { headers, formData: async () => form } as unknown as Request;
}

const owner = { id: "u1", role: "CUSTOMER" };

beforeEach(() => {
  vi.clearAllMocks();
  m.getSessionUser.mockResolvedValue(owner);
  m.ticketFindUnique.mockResolvedValue({ id: 7, userId: "u1", status: "OPEN" });
  m.attachmentCount.mockResolvedValue(0);
});

async function body(res: Response) {
  return (await res.json()) as { error?: string };
}

describe("POST /api/tickets/attachments guards", () => {
  it("refuses an anonymous caller with 401", async () => {
    m.getSessionUser.mockResolvedValueOnce(null);
    const res = await POST(upload({ ticketId: "7" }));
    expect(res.status).toBe(401);
  });

  it("refuses an oversized declared body with 413 before reading it", async () => {
    const res = await POST(upload({ ticketId: "7", contentLength: 40 * 1024 * 1024 }));
    expect(res.status).toBe(413);
    expect((await body(res)).error).toMatch(/Up to 5 images, 5 MB each/);
  });

  it("refuses a non-numeric or missing ticket with 400", async () => {
    for (const ticketId of ["abc", "0", "-3", "1.5", undefined]) {
      const res = await POST(upload({ ticketId }));
      expect(res.status).toBe(400);
    }
  });

  it("refuses more than five images at once", async () => {
    const res = await POST(upload({ ticketId: "7", files: 6 }));
    expect(res.status).toBe(400);
    expect((await body(res)).error).toMatch(/Up to 5 images/);
  });

  it("returns 404 for a ticket the caller does not own (no existence leak)", async () => {
    m.ticketFindUnique.mockResolvedValueOnce({ id: 7, userId: "someone-else", status: "OPEN" });
    const res = await POST(upload({ ticketId: "7" }));
    expect(res.status).toBe(404);
  });

  it("returns 404 for a ticket that does not exist", async () => {
    m.ticketFindUnique.mockResolvedValueOnce(null);
    expect((await POST(upload({ ticketId: "7" }))).status).toBe(404);
  });

  it("refuses a closed ticket for a customer", async () => {
    m.ticketFindUnique.mockResolvedValueOnce({ id: 7, userId: "u1", status: "CLOSED" });
    const res = await POST(upload({ ticketId: "7" }));
    expect(res.status).toBe(400);
    expect((await body(res)).error).toMatch(/closed/);
  });

  it("refuses once the whole ticket thread is at the image cap (40)", async () => {
    m.attachmentCount.mockResolvedValueOnce(40);
    const res = await POST(upload({ ticketId: "7", files: 1 }));
    expect(res.status).toBe(400);
    expect((await body(res)).error).toMatch(/image limit/);
  });

  it("a thread with 39 images plus 2 new ones is over the cap and refused", async () => {
    m.attachmentCount.mockResolvedValueOnce(39);
    const res = await POST(upload({ ticketId: "7", files: 2 }));
    expect(res.status).toBe(400);
  });
});
