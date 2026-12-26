import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  GAMERULE_ERR, INITIAL_RULE_STATE, answerQuery, confirmSet, parseGameruleLine, parseGameruleOutput, reduceRule, ruleByName, ruleNames, type RuleEvent, type RuleState, type RuleValue,
} from "@/lib/gamerules";
import { LOG_POLL_MAX, syncRule, type ConsoleLine, type Sent, type SyncDeps } from "@/lib/gamerules-sync";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const keep = ruleByName("keepInventory")!;
const tick = ruleByName("randomTickSpeed")!;

describe("RCON output (the command's own answer)", () => {
  it("parses realistic rcon-cli transcripts", () => {
    expect(parseGameruleOutput("Gamerule keepInventory is currently set to: false\n", "keepInventory")).toEqual({ kind: "value", raw: "false" });
    expect(parseGameruleOutput("Gamerule keepInventory is now set to: true  \r\n", "keepInventory")).toEqual({ kind: "set", raw: "true" });
    expect(parseGameruleOutput("Gamerule minecraft:keep_inventory is currently set to: true", "keep_inventory")).toEqual({ kind: "value", raw: "true" });
    expect(parseGameruleOutput("\n\nGamerule randomTickSpeed is currently set to: 3\n\n", "randomTickSpeed")).toEqual({ kind: "value", raw: "3" });
    expect(parseGameruleOutput("Some banner\nGamerule keepInventory is currently set to: false\nmore", "keepInventory")).toEqual({ kind: "value", raw: "false" });
    expect(parseGameruleOutput("\u001b[0mGamerule keepInventory is currently set to: false\u001b[0m", "keepInventory")).toEqual({ kind: "value", raw: "false" });
    expect(parseGameruleOutput("[Rcon: Gamerule keepInventory is now set to: true]", "keepInventory")).toEqual({ kind: "set", raw: "true" });
  });
  it("detects unknown rules in every error shape, and rejected values", () => {
    expect(parseGameruleOutput("Unknown or incomplete command, see below for error\ngamerule keep_inventory<--[HERE]", "keep_inventory")).toEqual({ kind: "unknown" });
    expect(parseGameruleOutput("Unknown or incomplete command, see below for error\n/gamerule <--[HERE]", "x")).toEqual({ kind: "unknown" });
    expect(parseGameruleOutput("gamerule <--[HERE]", "x")).toEqual({ kind: "unknown" });
    expect(parseGameruleOutput("Unknown or incomplete command, see below for error", "x")).toEqual({ kind: "unknown" });
    expect(parseGameruleOutput("Incorrect argument for command\ngamerule randomTickSpeed abc<--[HERE]", "randomTickSpeed")).toEqual({ kind: "rejected" });
  });
  it("empty, whitespace and unrelated output are not answers, and another rule's answer is ignored", () => {
    for (const o of ["", "   \n\r\n"]) expect(parseGameruleOutput(o, "keepInventory")).toEqual({ kind: "empty" });
    expect(parseGameruleOutput("There are 0 of a max of 20 players online:", "keepInventory")).toEqual({ kind: "other" });
    expect(parseGameruleOutput("Gamerule doFireTick is currently set to: true", "keepInventory")).toEqual({ kind: "other" });
    expect(parseGameruleOutput("Gamerule keepInventory is currently set to: maybe", "keepInventory")).toEqual({ kind: "other" });
  });
  it("answerQuery maps output to an answer; no output means read the log", () => {
    expect(answerQuery(keep, "keepInventory", "Gamerule keepInventory is currently set to: true")).toEqual({ kind: "value", value: true });
    expect(answerQuery(tick, "randomTickSpeed", "Gamerule randomTickSpeed is currently set to: 3")).toEqual({ kind: "value", value: 3 });
    expect(answerQuery(keep, "keepInventory", "Gamerule keepInventory is currently set to: 5")).toEqual({ kind: "silent" });
    expect(answerQuery(keep, "keep_inventory", "Unknown or incomplete command, see below for error\ngamerule keep_inventory<--[HERE]")).toEqual({ kind: "unknown" });
    expect(answerQuery(keep, "keepInventory", "")).toEqual({ kind: "silent" });
    expect(answerQuery(keep, "keepInventory", undefined)).toEqual({ kind: "log" });
  });
  it("confirmSet: confirmed, unconfirmed (no output), wrong value, unknown, rejected, silent", () => {
    expect(confirmSet(keep, "keepInventory", true, "Gamerule keepInventory is now set to: true")).toEqual({ ok: true, confirmed: true, value: true });
    expect(confirmSet(keep, "keepInventory", true, undefined)).toEqual({ ok: true, confirmed: false });
    expect(confirmSet(keep, "keepInventory", true, "Gamerule keepInventory is now set to: false")).toEqual({ ok: false, error: GAMERULE_ERR.mismatch });
    expect(confirmSet(keep, "keepInventory", true, "Gamerule keepInventory is currently set to: true")).toEqual({ ok: false, error: GAMERULE_ERR.mismatch });
    expect(confirmSet(keep, "keepInventory", true, "Unknown or incomplete command, see below for error\ngamerule keepInventory true<--[HERE]")).toEqual({ ok: false, error: GAMERULE_ERR.unknown });
    expect(confirmSet(tick, "randomTickSpeed", 5, "Incorrect argument for command")).toEqual({ ok: false, error: GAMERULE_ERR.rejected });
    expect(confirmSet(keep, "keepInventory", true, "")).toEqual({ ok: false, error: GAMERULE_ERR.noConfirm });
  });
  it("the log parser also reads the broadcast form and nameless error context lines", () => {
    expect(parseGameruleLine("[12:00:00] [Server thread/INFO]: [Rcon: Gamerule keepInventory is now set to: true]")).toEqual({ kind: "set", name: "keepInventory", raw: "true" });
    expect(parseGameruleLine("[12:00:00] [Server thread/INFO]: gamerule <--[HERE]")).toEqual({ kind: "unknown", name: null });
    expect(parseGameruleLine("[12:00:00] [Server thread/INFO]: <Steve> [Rcon: Gamerule keepInventory is now set to: true]")).toBeNull();
    expect(parseGameruleLine("[12:00:00] [Server thread/INFO]: [Rcon] Gamerule keepInventory is now set to: true")).toBeNull();
  });
});

/** A fake server and console used by syncRule, with the transcripts of the supported runtimes. */
function harness(opts: { rules?: Record<string, RuleValue>; rule?: typeof keep; family: "legacy" | "modern"; mode: "rcon" | "log" | "silent"; throwOn?: "query" | "set"; extraLog?: (name: string) => string[] }) {
  const rules: Record<string, RuleValue> = { keepInventory: false, randomTickSpeed: 3, ...opts.rules };
  const known = (n: string) => (opts.family === "legacy" ? !n.includes("_") : n.includes("_") || n === "doFireTick");
  const logs: ConsoleLine[] = [];
  let ts = 0;
  const next = () => (ts = Math.max(ts, logs.at(-1)?.ts ?? 0) + 1);
  let cursor = 0;
  let state: RuleState = INITIAL_RULE_STATE;
  const events: RuleEvent[] = [];
  const sent: string[] = [];
  const toId = (n: string) => ruleByName(n)!.id;
  const answer = (n: string, v?: RuleValue): string => {
    if (!known(n)) return `Unknown or incomplete command, see below for error\ngamerule ${n}<--[HERE]`;
    if (v === undefined) return `Gamerule ${n} is currently set to: ${rules[toId(n)]}`;
    rules[toId(n)] = v;
    return `Gamerule ${n} is now set to: ${v}`;
  };
  const toLog = (out: string, query: boolean) => {
    // a real server logs the rule change broadcast, but not the reply to a query (sendSuccess(..., false)); errors reach the log in console builds
    for (const l of out.split("\n")) {
      if (/is currently set to/.test(l) && query && opts.mode === "log") logs.push({ ts: next(), text: `[12:00:00] [Server thread/INFO]: ${l}` });
      else if (/Unknown or incomplete/.test(l) || /<--\[HERE\]/.test(l)) logs.push({ ts: next(), text: `[12:00:00] [Server thread/INFO]: ${l}` });
      else if (/now set to/.test(l)) logs.push({ ts: next(), text: `[12:00:00] [Server thread/INFO]: [Rcon: ${l}]` });
    }
  };
  const run = (command: string): string | undefined => {
    sent.push(command);
    const [, n, v] = command.split(" ");
    const out = answer(n, v === undefined ? undefined : v === "true" ? true : v === "false" ? false : Number(v));
    if (opts.mode === "silent") return "";
    if (opts.mode === "log") {
      toLog(out, v === undefined);
      return undefined;
    }
    return out;
  };
  const d: SyncDeps = {
    query: async (n) => {
      if (opts.throwOn === "query") throw new Error("boom");
      const out = run(`gamerule ${n}`);
      return { ok: true, data: answerQuery(ruleByName(n)!, n, out) } as Sent;
    },
    set: async (n, v) => {
      if (opts.throwOn === "set") throw new Error("boom");
      const out = run(`gamerule ${n} ${v}`);
      const r = confirmSet(ruleByName(n)!, n, v, out);
      return r.ok ? { ok: true, data: r.confirmed ? { kind: "value", value: v } : { kind: "log" } } : { ok: false, error: r.error };
    },
    readLog: async () => {
      const fresh = logs.filter((l) => l.ts > cursor);
      if (fresh.length) cursor = fresh[fresh.length - 1].ts;
      return fresh;
    },
    sleep: async () => {},
    dispatch: (ev) => {
      events.push(ev);
      state = reduceRule(state, ev, ruleNames(opts.rule ?? keep, opts.family));
    },
    state: () => state,
    onError: vi.fn(),
    alive: () => true,
    logMode: () => true,
    setLogMode: () => {},
  };
  return { d, rules, sent, events, logs, get state() { return state; } };
}

describe("syncRule: Docker / RCON (output returned)", () => {
  it("reads a legacy server's value without touching the log", async () => {
    const h = harness({ family: "legacy", mode: "rcon", rules: { keepInventory: true } });
    await syncRule(keep, "legacy", false, null, h.d);
    expect(h.state).toMatchObject({ status: "known", value: true });
    expect(h.sent).toEqual(["gamerule keepInventory"]);
  });
  it("a set is confirmed by the set reply AND an independent read-back", async () => {
    const h = harness({ family: "modern", mode: "rcon" });
    await syncRule(keep, "modern", true, true, h.d);
    expect(h.sent).toEqual(["gamerule keep_inventory true", "gamerule keep_inventory"]);
    expect(h.state).toMatchObject({ status: "known", value: true });
    expect(h.d.onError).not.toHaveBeenCalled();
  });
  it("tries the other family when the first name is unknown, then marks unsupported", async () => {
    const h = harness({ family: "legacy", mode: "rcon" });
    await syncRule(keep, "modern", true, null, h.d); // modern names asked of a legacy server
    expect(h.sent).toEqual(["gamerule keep_inventory", "gamerule keepInventory"]);
    expect(h.state).toMatchObject({ status: "known", nameIdx: 1 });
    const none = harness({ family: "legacy", mode: "rcon" });
    const fire = ruleByName("randomTickSpeed")!;
    none.d.query = async (n) => ({ ok: true, data: answerQuery(fire, n, `Unknown or incomplete command, see below for error\ngamerule ${n}<--[HERE]`) });
    await syncRule(fire, "legacy", false, null, none.d);
    expect(none.state.status).toBe("unsupported");
  });
  it("never sends a legacy-only rule to a modern server", async () => {
    const fire = ruleByName("doFireTick")!;
    const h = harness({ rule: fire, family: "modern", mode: "rcon" });
    await syncRule(fire, "modern", true, null, h.d);
    expect(h.sent).toEqual([]);
    expect(h.state.status).toBe("unsupported");
  });
  it("a set the server answers with another value or an error ends failed, and sends no read-back", async () => {
    const h = harness({ family: "legacy", mode: "rcon" });
    h.d.set = async () => ({ ok: false, error: GAMERULE_ERR.mismatch });
    await syncRule(keep, "legacy", false, true, h.d);
    expect(h.state.status).toBe("failed");
    expect(h.d.onError).toHaveBeenCalledWith(GAMERULE_ERR.mismatch);
    expect(h.sent).toEqual([]);
  });
});

describe("syncRule: log fallback (Pterodactyl / Crafty)", () => {
  it("reads the reply from lines that appeared after the command and ignores stale ones", async () => {
    const h = harness({ family: "legacy", mode: "log", rules: { keepInventory: true } });
    h.logs.push({ ts: 1, text: "[11:59:00] [Server thread/INFO]: Gamerule keepInventory is currently set to: false" }); // old reply
    await syncRule(keep, "legacy", false, null, h.d);
    expect(h.state).toMatchObject({ status: "known", value: true });
  });
  it("a trailing old reply never satisfies the next read of the same rule", async () => {
    const h = harness({ family: "legacy", mode: "log" });
    await syncRule(keep, "legacy", false, null, h.d);
    h.rules.keepInventory = true;
    await syncRule(keep, "legacy", false, null, h.d);
    expect(h.state.value).toBe(true);
  });
  it("a set needs the read-back reply, the 'now set to' broadcast alone does not confirm", async () => {
    const h = harness({ family: "legacy", mode: "log" });
    await syncRule(keep, "legacy", false, true, h.d);
    expect(h.sent).toEqual(["gamerule keepInventory true", "gamerule keepInventory"]);
    expect(h.state).toMatchObject({ status: "known", value: true });
    const silent = harness({ family: "legacy", mode: "log" });
    silent.d.query = async () => ({ ok: true, data: { kind: "log" } }); // the server never prints the query reply
    await syncRule(keep, "legacy", false, true, silent.d);
    expect(silent.state.status).toBe("timeout");
  });
  it("the newest reply in a batch wins, and polling is capped", async () => {
    const h = harness({ family: "legacy", mode: "log" });
    let polls = 0;
    h.d.readLog = async () => {
      polls++;
      return polls === 2 ? [{ ts: 1, text: "[1:00:00] [Server thread/INFO]: Gamerule keepInventory is currently set to: false" }, { ts: 2, text: "[1:00:00] [Server thread/INFO]: Gamerule keepInventory is currently set to: true" }] : [];
    };
    h.d.query = async () => ({ ok: true, data: { kind: "log" } });
    await syncRule(keep, "legacy", false, null, h.d);
    expect(h.state).toMatchObject({ status: "known", value: true });
    const quiet = harness({ family: "legacy", mode: "log" });
    let looks = 0;
    quiet.d.readLog = async () => (looks++, []);
    quiet.d.query = async () => ({ ok: true, data: { kind: "log" } });
    await syncRule(keep, "legacy", false, null, quiet.d);
    expect(looks).toBeLessThanOrEqual(LOG_POLL_MAX + 2);
  });
  it("an unknown-rule line from the log switches the family (Paper 1.20 / vanilla 1.21.11 transcripts)", async () => {
    const h = harness({ family: "modern", mode: "log" });
    await syncRule(keep, "legacy", false, null, h.d); // legacy name asked of a modern server
    expect(h.sent).toEqual(["gamerule keepInventory", "gamerule keep_inventory"]);
    expect(h.state.status).toBe("known");
    const mk = () => {
      const n = harness({ family: "modern", mode: "log" });
      n.d.query = async (name) => {
        n.sent.push(`gamerule ${name}`);
        if (name === "keepInventory") n.logs.push({ ts: 99, text: "[12:00:00] [Server thread/INFO]: gamerule <--[HERE]" });
        else n.logs.push({ ts: 100, text: "[12:00:00] [Server thread/INFO]: Gamerule keep_inventory is currently set to: false" });
        return { ok: true, data: { kind: "log" } };
      };
      return n;
    };
    // a nameless error line is never evidence about this rule: it times out instead of marking it unsupported
    const nameless = mk();
    await syncRule(keep, "legacy", false, null, nameless.d);
    expect(nameless.state.status).toBe("timeout");
    // silence on an unsure version: the other family is tried once
    const retry = mk();
    await syncRule(keep, "legacy", true, null, retry.d);
    expect(retry.state).toMatchObject({ status: "known", value: false, nameIdx: 1 });
  });
});

describe("syncRule: silence and failures", () => {
  it("silence on a modern or unparsable version tries the other family once, otherwise ends in timeout", async () => {
    const h = harness({ family: "legacy", mode: "silent" });
    await syncRule(keep, "modern", true, null, h.d);
    expect(h.sent).toEqual(["gamerule keep_inventory", "gamerule keepInventory"]);
    expect(h.state.status).toBe("timeout");
    const l = harness({ family: "legacy", mode: "silent" });
    await syncRule(keep, "legacy", false, null, l.d);
    expect(l.sent).toEqual(["gamerule keepInventory"]);
    expect(l.state.status).toBe("timeout");
  });
  it("after a CONFIRMED set a silent read-back is a timeout: the set is never resent under the other name", async () => {
    const h = harness({ family: "modern", mode: "rcon" });
    h.d.query = async (n) => {
      h.sent.push(`gamerule ${n}`);
      return { ok: true, data: { kind: "silent" } };
    };
    await syncRule(keep, "modern", true, true, h.d);
    expect(h.sent.filter((c) => c.endsWith(" true"))).toEqual(["gamerule keep_inventory true"]);
    expect(h.state.status).toBe("timeout");
    expect(h.state.status).not.toBe("unsupported");
  });
  it("an unconfirmed set (no confirmation) may still retry the other family on silence", async () => {
    const h = harness({ family: "legacy", mode: "silent" });
    await syncRule(keep, "modern", true, true, h.d);
    expect(h.sent.map((c) => c.split(" ")[1])).toEqual(["keep_inventory", "keepInventory"]);
  });
  it("a rejected action ends failed, reports once and never throws", async () => {
    for (const throwOn of ["query", "set"] as const) {
      const h = harness({ family: "legacy", mode: "rcon", throwOn });
      await expect(syncRule(keep, "legacy", false, throwOn === "set" ? true : null, h.d)).resolves.toBeUndefined();
      expect(h.state.status).toBe("failed");
      expect(h.d.onError).toHaveBeenCalledTimes(1);
    }
  });
  it("a failed result from the action is shown and ends failed", async () => {
    const h = harness({ family: "legacy", mode: "rcon" });
    h.d.query = async () => ({ ok: false, error: "Too many requests, try again in a minute." });
    await syncRule(keep, "legacy", false, null, h.d);
    expect(h.state.status).toBe("failed");
    expect(h.d.onError).toHaveBeenCalledWith("Too many requests, try again in a minute.");
  });
});


describe("mock provisioner responder and wiring", () => {
  const mock = read("src/lib/provisioner/mock-gamerules.ts") + read("src/lib/provisioner/mock.ts");
  it("answers both families with state and errors for the wrong one", () => {
    expect(mock).toContain("function mockGamerule(");
    expect(mock).toContain("is currently set to");
    expect(mock).toContain("is now set to");
    expect(mock).toContain("Unknown or incomplete command, see below for error");
    expect(mock).toContain("ruleFamilyFor(version)");
  });
  it("the command path returns the runtime's output only where it exists", () => {
    expect(read("src/lib/provisioner/types.ts")).toContain("Promise<string | void>");
    expect(read("src/lib/provisioner/docker.ts")).toMatch(/dial tcp[\s\S]{0,200}return out;/);
    expect(read("src/lib/servers.ts")).toContain("Promise<string | undefined>");
  });
  it("setGameRule only logs after a confirmation (or marks an unconfirmable runtime as sent) and the console GET is rate limited", () => {
    const a = read("src/actions/gamerules.ts");
    expect(a.indexOf("confirmSet(")).toBeLessThan(a.indexOf('logActivity(serverId, g.user.id, "gamerule.set"'));
    expect(a).toContain("if (!outcome.ok) return fail(outcome.error)");
    expect(read("src/app/api/servers/[id]/console/route.ts")).toContain("allowHit(`console-get:");
  });
  it("the card drives syncRule, clears drafts and always releases the busy state", () => {
    const c = read("src/components/panel/gamerules-card.tsx");
    expect(c).toContain("syncRule(");
    expect(c).toContain("delete n[rule.id]");
    expect(c).toMatch(/try \{[\s\S]*?await sync\(rule, null\)[\s\S]*?\} finally \{\s*if \(alive\.current\) setBusy\(null\)/);
  });
});
