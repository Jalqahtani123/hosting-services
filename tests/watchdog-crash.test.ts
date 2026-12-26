import { beforeEach, describe, expect, it, vi } from "vitest";
import { mapPowerState, mapState, oomKilledWhileStopped, type DockerState } from "@/lib/provisioner/docker-state";

const m = vi.hoisted(() => ({
  telemetry: { status: "CRASHED" } as Record<string, unknown>,
  logs: [] as { ts: number; text: string; level: string }[],
  recent: 0,
  created: [] as Record<string, unknown>[],
  updates: [] as Record<string, unknown>[],
  starts: 0,
  notes: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    server: {
      findMany: async () => [{ id: "s1", name: "Srv", ownerId: "u1", lastStartedAt: null }],
      update: async (a: Record<string, unknown>) => void m.updates.push(a),
    },
    crashEvent: { count: async () => m.recent, create: async (a: { data: Record<string, unknown> }) => void m.created.push(a.data) },
  },
}));
vi.mock("@/lib/provisioner", () => ({ getProvisioner: () => ({ telemetry: async () => m.telemetry, logs: async () => m.logs }) }));
vi.mock("@/lib/servers", () => ({ loadServer: async () => ({ id: "s1", provisioner: "DOCKER" }), powerServer: async () => void m.starts++ }));
vi.mock("@/lib/notify", () => ({ notifyUser: async (_u: string, n: Record<string, unknown>) => void m.notes.push(n) }));
vi.mock("@/lib/discord", () => ({ notifyDiscord: async () => {} }));
vi.mock("@/lib/audit", () => ({ audit: async () => {} }));
vi.mock("@/lib/telemetry-history", () => ({ recordTelemetry: () => {} }));

import { runWatchdog } from "@/lib/watchdog";

const st = (o: Partial<DockerState>): DockerState => ({ Status: "exited", Running: false, StartedAt: "", ExitCode: 0, OOMKilled: false, ...o });
const line = (text: string, level = "info") => ({ ts: Date.now(), text, level });

describe("docker state mapping", () => {
  it("137 / 143 are a normal stop unless OOMKilled; other non-zero exits crash", () => {
    expect(mapState(st({ ExitCode: 137 }))).toBe("STOPPED");
    expect(mapState(st({ ExitCode: 143 }))).toBe("STOPPED");
    expect(mapState(st({ ExitCode: 137, OOMKilled: true }))).toBe("CRASHED");
    expect(mapState(st({ ExitCode: 143, OOMKilled: true }))).toBe("CRASHED");
    expect(mapState(st({ ExitCode: 1 }))).toBe("CRASHED");
    expect(mapState(st({ ExitCode: 0, OOMKilled: true }))).toBe("STOPPED");
    expect(mapState(st({ Status: "created", ExitCode: 0 }))).toBe("STOPPED");
    expect(mapState(st({ Status: "dead" }))).toBe("CRASHED");
  });
  it("restarting: a non-zero exit (OOM or not) is a crash, zero is just starting; running ignores OOMKilled", () => {
    expect(mapState(st({ Status: "restarting", ExitCode: 137, OOMKilled: true }))).toBe("CRASHED");
    expect(mapState(st({ Status: "restarting", ExitCode: 1 }))).toBe("CRASHED");
    expect(mapState(st({ Status: "restarting", ExitCode: 0 }))).toBe("STARTING");
    expect(mapState(st({ Status: "running", Running: true, OOMKilled: true }))).toBe("RUNNING");
  });
  it("a deliberate stop or kill is never a memory crash, even with a stale OOMKilled flag", () => {
    expect(mapPowerState(st({ ExitCode: 143, OOMKilled: true }))).toBe("STOPPED");
    expect(mapPowerState(st({ ExitCode: 137, OOMKilled: true }))).toBe("STOPPED");
  });
  it("OOMKilled only counts while the container is not running", () => {
    expect(oomKilledWhileStopped(st({ OOMKilled: true }))).toBe(true);
    expect(oomKilledWhileStopped(st({ Running: true, Status: "running", OOMKilled: true }))).toBe(false);
    expect(oomKilledWhileStopped(st({ OOMKilled: false }))).toBe(false);
  });
});

describe("watchdog crash events", () => {
  beforeEach(() => {
    m.telemetry = { status: "CRASHED" };
    m.logs = [];
    m.recent = 0;
    m.created = [];
    m.updates = [];
    m.starts = 0;
    m.notes = [];
  });

  it("an OOMKilled container is recorded as OOM with a tagged, redacted detail, and restarted", async () => {
    m.telemetry = { status: "CRASHED", oomKilled: true };
    m.logs = [line("[10:00:00] [Server thread/INFO]: saving at /srv/mc/volumes/abc/world 10.0.0.5")];
    await runWatchdog();
    expect(m.created).toHaveLength(1);
    expect(m.created[0]).toMatchObject({ kind: "OOM", restarted: true });
    expect(String(m.created[0].detail)).toMatch(/^\[oom-killed\] /);
    expect(String(m.created[0].detail)).not.toMatch(/\/srv|10\.0\.0\.5/);
    expect(m.starts).toBe(1);
  });

  it("a manual Kill (137, no OOMKilled) is a plain CRASH when the watchdog fires, never tagged OOM", async () => {
    m.telemetry = { status: "STOPPED" };
    m.logs = [line("[10:00:00] [Server thread/INFO]: Stopping server")];
    await runWatchdog();
    expect(m.created[0]).toMatchObject({ kind: "CRASH" });
    expect(String(m.created[0].detail ?? "")).not.toMatch(/oom/);
  });

  it("player chat can't turn a crash into an OOM", async () => {
    m.logs = [line("[10:00:00] [Server thread/INFO]: <Steve> OutOfMemoryError OOMKilled lol")];
    await runWatchdog();
    expect(m.created[0]).toMatchObject({ kind: "CRASH" });
  });

  it("the restart cap is intact: after 3 restarts in 10 minutes it stops and pauses auto-restart", async () => {
    m.telemetry = { status: "CRASHED", oomKilled: true };
    m.recent = 3;
    await runWatchdog();
    expect(m.created[0]).toMatchObject({ kind: "OOM", restarted: false });
    expect(m.starts).toBe(0);
    expect(m.updates[0]).toMatchObject({ data: { desiredRunning: false, status: "CRASHED" } });
  });
});
