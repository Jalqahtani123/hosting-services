import { describe, expect, it } from "vitest";

const load = async () => (await import(/* @vite-ignore */ ["..", "fallback", "lib.mjs"].join("/"))) as Record<string, (...a: unknown[]) => unknown> & { NAME_RE: RegExp };
const b64 = (s: string) => `Basic ${Buffer.from(s).toString("base64")}`;

describe("fallback service helpers", () => {
  it("checks basic auth against the admin email and password", async () => {
    const { checkBasicAuth } = await load();
    expect(checkBasicAuth(b64("Admin@Site.io:secret"), "admin@site.io", "secret")).toBe(true);
    expect(checkBasicAuth(b64("admin@site.io:wrong"), "admin@site.io", "secret")).toBe(false);
    expect(checkBasicAuth(b64("other@site.io:secret"), "admin@site.io", "secret")).toBe(false);
    expect(checkBasicAuth(undefined, "admin@site.io", "secret")).toBe(false);
    expect(checkBasicAuth(b64("admin@site.io:"), "admin@site.io", "")).toBe(false); // no password configured = locked
    expect(checkBasicAuth("Bearer x", "admin@site.io", "secret")).toBe(false);
  });
  it("only allows driftpvp_customer_* names", async () => {
    const { NAME_RE } = await load();
    expect(NAME_RE.test("driftpvp_customer_alpha")).toBe(true);
    for (const bad of ["mc-host-web", "mc-host-db", "driftpvp_customer_", "driftpvp_customer_a/../x", "x_driftpvp_customer_a", "driftpvp_customer_a b"]) expect(NAME_RE.test(bad)).toBe(false);
  });
  it("formats memory and uptime", async () => {
    const { formatBytes, uptime, memoryUsed, toRow } = await load();
    expect(formatBytes(512 * 1024 ** 2)).toBe("512 MB");
    expect(formatBytes(1.5 * 1024 ** 3)).toBe("1.5 GB");
    expect(uptime(new Date(1_700_000_000_000).toISOString(), 1_700_000_000_000 + 90 * MIN)).toBe("1h 30m");
    expect(uptime("0001-01-01T00:00:00Z", 1_700_000_000_000)).toBe("-");
    expect(memoryUsed({ memory_stats: { usage: 3000, stats: { inactive_file: 1000 } } })).toBe(2000);
    expect(memoryUsed({})).toBeNull();
    const row = toRow({ Names: ["/driftpvp_customer_a"], State: "exited" }, null, null) as { running: boolean; memory: string; uptime: string };
    expect(row).toMatchObject({ running: false, memory: "-", uptime: "-" });
  });
});
const MIN = 60_000;
