import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  server: { id: "s1", software: "VELOCITY", version: "4.4.1" } as { id: string; software: string; version: string },
  update: vi.fn(async () => ({})),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "u1", role: "USER" }) }));
vi.mock("@/lib/access", () => ({ assertServerPerm: async () => ({ server: h.server, perms: { owner: true } }), DESTRUCTIVE_STAFF_MESSAGE: "x", powerPermission: () => "power" }));
vi.mock("@/lib/prisma", () => ({ prisma: { server: { update: h.update } } }));

import { setJavaVersion } from "@/actions/tools";

beforeEach(() => {
  h.update.mockClear();
  h.server = { id: "s1", software: "VELOCITY", version: "4.4.1" };
});

describe("setJavaVersion", () => {
  it("rejects a Java too old for the proxy version and stores nothing", async () => {
    const r = await setJavaVersion("s1", 21);
    expect(r).toMatchObject({ ok: false });
    expect(JSON.stringify(r)).toMatch(/Velocity 4\.x needs at least Java 25/);
    expect(h.update).not.toHaveBeenCalled();
  });

  it("accepts a sufficient Java and automatic for proxies", async () => {
    expect(await setJavaVersion("s1", 25)).toMatchObject({ ok: true });
    expect(await setJavaVersion("s1", null)).toMatchObject({ ok: true });
    expect(h.update).toHaveBeenCalledTimes(2);
  });

  it("game servers keep the old behaviour (no compatibility rejection)", async () => {
    h.server = { id: "s1", software: "PAPER", version: "1.21.11" };
    expect(await setJavaVersion("s1", 8)).toMatchObject({ ok: true });
    expect(h.update).toHaveBeenCalledTimes(1);
  });
});
