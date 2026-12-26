import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const h = vi.hoisted(() => ({
  server: { edition: "JAVA", software: "PAPER", status: "RUNNING" } as { edition: string; software: string; status: string },
  denied: false,
  output: undefined as string | undefined,
  allow: true,
  sent: [] as string[],
  logged: [] as string[][],
}));

vi.mock("@/lib/session", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/access", () => ({
  assertServerPerm: async (_id: string, _u: unknown, perm: string) => {
    if (h.denied || perm !== "console") throw new Error("You do not have permission for this action");
    return { server: h.server };
  },
}));
vi.mock("@/lib/servers", () => ({ sendCommand: async (_id: string, c: string) => (h.sent.push(c), h.output) }));
vi.mock("@/lib/activity", () => ({ logActivity: async (...a: string[]) => void h.logged.push(a) }));
vi.mock("@/lib/rate-limit", () => ({ allowHit: () => h.allow }));

import { queryGameRule, setGameRule } from "@/actions/gamerules";
import { GAMERULE_ERR } from "@/lib/gamerules";
import { mockGamerule } from "@/lib/provisioner/mock-gamerules";

beforeEach(() => {
  h.server = { edition: "JAVA", software: "PAPER", status: "RUNNING" };
  h.denied = false;
  h.output = undefined;
  h.allow = true;
  h.sent = [];
  h.logged = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("setGameRule", () => {
  it("confirmed: success, the plain activity entry, exact command", async () => {
    h.output = "Gamerule keepInventory is now set to: true";
    const r = await setGameRule("s1", "keepInventory", true);
    expect(r).toMatchObject({ ok: true, data: { kind: "value", value: true } });
    expect(h.sent).toEqual(["gamerule keepInventory true"]);
    expect(h.logged).toEqual([["s1", "u1", "gamerule.set", "keepInventory=true"]]);
  });
  it("a runtime with no output logs the attempt as sent", async () => {
    const r = await setGameRule("s1", "randomTickSpeed", 7);
    expect(r).toMatchObject({ ok: true, data: { kind: "log" } });
    expect(h.logged).toEqual([["s1", "u1", "gamerule.set", "randomTickSpeed=7 (sent)"]]);
  });
  it("mismatch and empty or garbled output are errors but are logged as unconfirmed", async () => {
    h.output = "Gamerule keepInventory is now set to: false";
    expect(await setGameRule("s1", "keepInventory", true)).toEqual({ ok: false, error: GAMERULE_ERR.mismatch });
    for (const out of ["", "  \n", "banner only"]) {
      h.output = out;
      expect(await setGameRule("s1", "keepInventory", true)).toEqual({ ok: false, error: GAMERULE_ERR.noConfirm });
    }
    expect(h.logged).toHaveLength(4);
    expect(h.logged.every((l) => l[3] === "keepInventory=true (unconfirmed)")).toBe(true);
  });
  it("unknown name and rejected value prove nothing applied: error, no activity entry", async () => {
    h.output = "Unknown or incomplete command, see below for error\ngamerule keep_inventory<--[HERE]";
    expect(await setGameRule("s1", "keep_inventory", true)).toEqual({ ok: false, error: GAMERULE_ERR.unknown });
    h.output = "Incorrect argument for command";
    expect(await setGameRule("s1", "randomTickSpeed", 5)).toEqual({ ok: false, error: GAMERULE_ERR.rejected });
    expect(h.logged).toEqual([]);
  });
  it("refuses non-catalogue names, injection and bad values before sending anything", async () => {
    expect((await setGameRule("s1", "op Steve", true)).ok).toBe(false);
    expect((await setGameRule("s1", "keepInventory true; op Steve", true)).ok).toBe(false);
    expect(await setGameRule("s1", "randomTickSpeed", 99999)).toEqual({ ok: false, error: GAMERULE_ERR.rejected });
    expect(await setGameRule("s1", "keepInventory", "yes" as never)).toEqual({ ok: false, error: GAMERULE_ERR.rejected });
    expect(h.sent).toEqual([]);
    expect(h.logged).toEqual([]);
  });
  it("refuses Bedrock, proxies, stopped servers, a missing permission and a rate-limited caller", async () => {
    h.server = { edition: "BEDROCK", software: "BEDROCK", status: "RUNNING" };
    expect(await setGameRule("s1", "keepInventory", true)).toMatchObject({ ok: false, error: "Game rules are only available for Java game servers" });
    h.server = { edition: "JAVA", software: "VELOCITY", status: "RUNNING" };
    expect((await setGameRule("s1", "keepInventory", true)).ok).toBe(false);
    h.server = { edition: "JAVA", software: "PAPER", status: "STOPPED" };
    expect(await setGameRule("s1", "keepInventory", true)).toMatchObject({ ok: false, error: "Game rules can only be changed while the server is running" });
    h.server.status = "RUNNING";
    h.allow = false;
    expect(await setGameRule("s1", "keepInventory", true)).toMatchObject({ ok: false, error: "Too many requests, try again in a minute." });
    h.allow = true;
    h.denied = true;
    expect((await setGameRule("s1", "keepInventory", true)).ok).toBe(false);
    expect(h.sent).toEqual([]);
    expect(h.logged).toEqual([]);
  });
});

describe("queryGameRule", () => {
  it("answers from the command output, or asks for the log when the runtime returns none", async () => {
    h.output = "Gamerule randomTickSpeed is currently set to: 3\n";
    expect(await queryGameRule("s1", "randomTickSpeed")).toMatchObject({ ok: true, data: { kind: "value", value: 3 } });
    expect(h.sent).toEqual(["gamerule randomTickSpeed"]);
    h.output = undefined;
    expect(await queryGameRule("s1", "randomTickSpeed")).toMatchObject({ ok: true, data: { kind: "log" } });
    h.output = "";
    expect(await queryGameRule("s1", "randomTickSpeed")).toMatchObject({ ok: true, data: { kind: "silent" } });
    h.output = "Unknown or incomplete command, see below for error\ngamerule keep_inventory<--[HERE]";
    expect(await queryGameRule("s1", "keep_inventory")).toMatchObject({ ok: true, data: { kind: "unknown" } });
    expect(h.logged).toEqual([]);
  });
  it("applies the same refusals and never sends a non-catalogue name", async () => {
    expect((await queryGameRule("s1", "list")).ok).toBe(false);
    h.allow = false;
    expect((await queryGameRule("s1", "keepInventory")).ok).toBe(false);
    h.allow = true;
    h.denied = true;
    expect((await queryGameRule("s1", "keepInventory")).ok).toBe(false);
    h.denied = false;
    h.server.status = "STOPPED";
    expect((await queryGameRule("s1", "keepInventory")).ok).toBe(false);
    expect(h.sent).toEqual([]);
  });
});

describe("mock provisioner responder (pure)", () => {
  it("keeps state and answers only in the family of the server version", () => {
    const rules = new Map<string, boolean | number>();
    expect(mockGamerule(rules, "1.20.4", "gamerule keepInventory")).toBe("Gamerule keepInventory is currently set to: false");
    expect(mockGamerule(rules, "1.20.4", "gamerule keepInventory true")).toBe("Gamerule keepInventory is now set to: true");
    expect(mockGamerule(rules, "1.20.4", "gamerule keepInventory")).toBe("Gamerule keepInventory is currently set to: true");
    expect(mockGamerule(rules, "1.20.4", "gamerule keep_inventory")).toBe("Unknown or incomplete command, see below for error\ngamerule keep_inventory<--[HERE]");
    expect(mockGamerule(rules, "26.1", "gamerule keep_inventory")).toBe("Gamerule keep_inventory is currently set to: true");
    expect(mockGamerule(rules, "26.1", "gamerule keepInventory")).toContain("<--[HERE]");
    expect(mockGamerule(rules, "26.1", "gamerule doFireTick")).toContain("<--[HERE]");
    expect(mockGamerule(rules, "1.20.4", "gamerule randomTickSpeed 12")).toBe("Gamerule randomTickSpeed is now set to: 12");
    expect(mockGamerule(rules, "1.20.4", "gamerule randomTickSpeed abc")).toContain("Incorrect argument");
    expect(mockGamerule(rules, "1.20.4", "gamerule nope")).toContain("Unknown or incomplete command");
  });
  it("the adapter routes gamerule commands to the responder and the Docker adapter returns the exec output", () => {
    const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
    expect(read("src/lib/provisioner/mock.ts")).toContain("return mockGamerule(s.rules, server.version, command)");
    expect(read("src/lib/provisioner/docker.ts")).toMatch(/dial tcp[\s\S]{0,200}return out;/);
  });
});
