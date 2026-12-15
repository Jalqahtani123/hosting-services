import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { guardConfig, heartbeat, isPaused, nextState, shutdownsPaused } from "@/lib/downtime-guard";
import { buildContainerSpec } from "@/lib/provisioner/docker";

const MIN = 60_000;
const HOUR = 3_600_000;
const cfg = guardConfig({});

describe("downtime guard", () => {
  it("defaults to a 6 hour grace window after a 5 minute outage", () => {
    expect(cfg).toEqual({ outageMs: 5 * MIN, graceMs: 6 * HOUR });
    expect(guardConfig({ DOWNTIME_GRACE_HOURS: "2", DOWNTIME_OUTAGE_MINUTES: "10" })).toEqual({ outageMs: 10 * MIN, graceMs: 2 * HOUR });
  });
  it("never starts a window on a fresh install or a normal 30 s tick", () => {
    expect(nextState(null, 1000, cfg).graceUntil).toBe(0);
    const s = nextState({ lastBeat: 1000, graceUntil: 0 }, 1000 + 30_000, cfg);
    expect(isPaused(s, 1000 + 30_000)).toBe(false);
  });
  it("starts the window when the heartbeat went stale, and keeps it until it ends", () => {
    const t = 10 * HOUR;
    const s = nextState({ lastBeat: t - 20 * MIN, graceUntil: 0 }, t, cfg);
    expect(s.graceUntil).toBe(t + 6 * HOUR);
    expect(isPaused(s, t + 5 * HOUR)).toBe(true);
    expect(isPaused(s, t + 6 * HOUR + 1)).toBe(false);
    // later healthy ticks do not shorten or extend it
    expect(nextState(s, t + 30_000, cfg).graceUntil).toBe(s.graceUntil);
  });
  it("persists through the state file", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "guard-")), "g.json");
    heartbeat(1_000_000, file, cfg);
    expect(shutdownsPaused(1_000_000, file)).toBe(false);
    heartbeat(1_000_000 + 2 * HOUR, file, cfg); // two hours offline
    expect(shutdownsPaused(1_000_000 + 3 * HOUR, file)).toBe(true);
    expect(shutdownsPaused(1_000_000 + 9 * HOUR, file)).toBe(false);
  });
  it("an unreadable state never blocks", () => {
    expect(shutdownsPaused(Date.now(), "/nonexistent/dir/guard.json")).toBe(false);
  });
});

describe("customer containers stay independent of the panel", () => {
  it("are created with restart policy unless-stopped", () => {
    const spec = buildContainerSpec({ id: "s1", ownerId: "u1", name: "alpha", slug: "alpha", ramGb: 4, cpuCores: 2, vcpuCount: 2, software: "PAPER", version: "1.21.4", port: 25600, bedrockEnabled: false } as never);
    expect(spec.HostConfig.RestartPolicy).toEqual({ Name: "unless-stopped" });
  });
  it("no source file stops containers from a signal or exit hook", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx|mjs)$/.test(e.name) && /(SIGTERM|SIGINT|beforeExit|process\.on\(\s*["']exit)/.test(fs.readFileSync(p, "utf8"))) hits.push(p);
      }
    };
    walk(path.join(process.cwd(), "src"));
    expect(hits).toEqual([]);
  });
});
