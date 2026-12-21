import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  access: { server: { id: "s1", software: "VELOCITY" }, perms: { owner: true } } as { server: { id: string; software: string }; perms: { owner: boolean } },
  secret: "top-secret-value\n",
  logActivity: vi.fn(async () => undefined),
}));

vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "u1", role: "USER" }) }));
vi.mock("@/lib/access", () => ({ assertServerPerm: async () => h.access }));
vi.mock("@/lib/files", () => ({ fileStore: () => ({ read: async () => h.secret }) }));
vi.mock("@/lib/activity", () => ({ logActivity: h.logActivity }));

import { revealForwardingSecret } from "@/actions/proxy";
import { resetRateLimits } from "@/lib/rate-limit";

beforeEach(() => {
  h.access = { server: { id: "s1", software: "VELOCITY" }, perms: { owner: true } };
  h.secret = "top-secret-value\n";
  h.logActivity.mockClear();
  resetRateLimits();
});

describe("revealForwardingSecret", () => {
  it("returns the secret to the owner and logs only that it was viewed", async () => {
    const r = await revealForwardingSecret("s1");
    expect(r).toMatchObject({ ok: true, data: "top-secret-value" });
    expect(h.logActivity).toHaveBeenCalledWith("s1", "u1", "proxy.secret.reveal");
    expect(JSON.stringify(h.logActivity.mock.calls)).not.toContain("top-secret-value");
  });

  it("refuses sub-users and staff (not the owner)", async () => {
    h.access.perms.owner = false;
    const r = await revealForwardingSecret("s1");
    expect(r).toMatchObject({ ok: false });
    expect(h.logActivity).not.toHaveBeenCalled();
  });

  it("only Velocity has a forwarding secret", async () => {
    h.access.server.software = "BUNGEECORD";
    expect(await revealForwardingSecret("s1")).toMatchObject({ ok: false });
  });

  it("reports a missing secret instead of returning an empty value", async () => {
    h.secret = "  \n";
    expect(await revealForwardingSecret("s1")).toMatchObject({ ok: false });
  });

  it("is rate limited", async () => {
    for (let i = 0; i < 10; i++) await revealForwardingSecret("s1");
    expect(await revealForwardingSecret("s1")).toMatchObject({ ok: false, error: expect.stringMatching(/Too many/) });
  });
});
