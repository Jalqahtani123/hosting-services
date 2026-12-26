import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  GAME_RULES, INITIAL_RULE_STATE, MODERN_RULE_NAMES_FROM, READ_GAP_MS, READ_MAX_RULES, RULE_GROUPS, buildQueryCommand, buildSetCommand, filterRules, gameRulesAvailability, parseGameruleLine, reduceRule,
  replyValue, ruleByName, ruleFamilyFor, ruleNames, validateRuleValue,
} from "@/lib/gamerules";
import { TOOL_IDS } from "@/components/panel/tools";
import { DICT } from "@/lib/i18n-dict";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const AR = /[\u0600-\u06FF]/;

describe("catalogue", () => {
  it("names are unique across both families and well formed", () => {
    const all = GAME_RULES.flatMap((r) => [r.id, ...(r.modern ? [r.modern] : [])]);
    expect(new Set(all).size).toBe(all.length);
    for (const r of GAME_RULES) {
      expect(r.id, r.id).toMatch(/^[a-z][A-Za-z0-9]+$/);
      if (r.modern) expect(r.modern, r.id).toMatch(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);
    }
    expect(GAME_RULES.length).toBeLessThanOrEqual(READ_MAX_RULES);
  });
  it("every rule has an English and an Arabic label and one-line help, a group and a default that validates", () => {
    const groups = new Set(RULE_GROUPS.map((g) => g.id));
    for (const r of GAME_RULES) {
      for (const f of [r.label, r.help]) {
        expect(f.en.trim(), r.id).not.toBe("");
        expect(f.ar, r.id).toMatch(AR);
        expect(f.en).not.toContain("\n");
      }
      expect(groups.has(r.group), r.id).toBe(true);
      expect(validateRuleValue(r.type, r.default).ok, r.id).toBe(true);
      if (r.type.kind === "int") expect(r.type.min).toBeLessThanOrEqual(r.type.max);
    }
    for (const g of RULE_GROUPS) {
      expect(GAME_RULES.some((r) => r.group === g.id), g.id).toBe(true);
      expect(g.title.ar).toMatch(AR);
    }
  });
  it("search finds English and Arabic labels, names and ignores Arabic spelling variants", () => {
    expect(filterRules(GAME_RULES, "keep inventory").map((r) => r.id)).toContain("keepInventory");
    expect(filterRules(GAME_RULES, "keep_inventory").map((r) => r.id)).toContain("keepInventory");
    expect(filterRules(GAME_RULES, "الاحتفاظ بالمخزون").map((r) => r.id)).toContain("keepInventory");
    expect(filterRules(GAME_RULES, "الاحتفاظ بالمخزون").map((r) => r.id)).not.toContain("doFireTick");
    expect(filterRules(GAME_RULES, "  ")).toBe(GAME_RULES);
    expect(filterRules(GAME_RULES, "zzzz")).toEqual([]);
  });
});

describe("version families", () => {
  it("uses legacy names below the threshold and snake_case from it", () => {
    expect(MODERN_RULE_NAMES_FROM).toBe("1.21.11");
    expect(ruleFamilyFor("1.20.4")).toBe("legacy");
    expect(ruleFamilyFor("1.21.10")).toBe("legacy");
    expect(ruleFamilyFor("1.21.11")).toBe("modern");
    expect(ruleFamilyFor("1.21.11-pre1")).toBe("modern");
    expect(ruleFamilyFor("26.1")).toBe("modern");
    expect(ruleFamilyFor("26.4.1")).toBe("modern");
    expect(ruleFamilyFor("1.8.8")).toBe("legacy");
    expect(ruleFamilyFor("garbage")).toBe("legacy");
    expect(ruleFamilyFor(null)).toBe("legacy");
  });
  it("lists the preferred name first and falls back to the other family", () => {
    const keep = ruleByName("keepInventory")!;
    expect(ruleNames(keep, "legacy")).toEqual(["keepInventory", "keep_inventory"]);
    expect(ruleNames(keep, "modern")).toEqual(["keep_inventory", "keepInventory"]);
    const fire = ruleByName("doFireTick")!;
    expect(ruleNames(fire, "modern")).toEqual(["doFireTick"]);
    expect(ruleByName("keep_inventory")).toBe(keep);
  });
});

describe("command builder: strict whitelist", () => {
  it("builds the plain command for catalogue rules and valid values", () => {
    expect(buildSetCommand("keepInventory", true)).toMatchObject({ ok: true, command: "gamerule keepInventory true" });
    expect(buildSetCommand("keep_inventory", "false")).toMatchObject({ ok: true, command: "gamerule keep_inventory false" });
    expect(buildSetCommand("randomTickSpeed", 20)).toMatchObject({ ok: true, command: "gamerule randomTickSpeed 20" });
    expect(buildSetCommand("randomTickSpeed", "0")).toMatchObject({ ok: true, command: "gamerule randomTickSpeed 0" });
    expect(buildQueryCommand("doDaylightCycle")).toBe("gamerule doDaylightCycle");
  });
  it("rejects injection, newlines, wrong types, out of range numbers and unknown rules", () => {
    for (const bad of ["keepInventory true; op Steve", "keepInventory true\nop Steve", "keepInventory ", "keepinventory", "op Steve", "", "../x", "keepInventory\u0000"]) {
      expect(buildSetCommand(bad, true), bad).toEqual({ ok: false, reason: "unknownRule" });
      expect(buildQueryCommand(bad), bad).toBeNull();
    }
    expect(buildSetCommand(42, true).ok).toBe(false);
    expect(buildSetCommand(undefined, true).ok).toBe(false);
    for (const v of ["true; op Steve", "true\nop Steve", "yes", 1, 0, null, undefined, "TRUE", {}]) expect(buildSetCommand("keepInventory", v), String(v)).toEqual({ ok: false, reason: "badValue" });
    for (const v of [-1, 4097, 1.5, Number.NaN, Infinity, "3 4", "3;op", "1e3", "0x10", "", true, "99999999999"]) expect(buildSetCommand("randomTickSpeed", v), String(v)).toEqual({ ok: false, reason: "badValue" });
    expect(buildSetCommand("playersSleepingPercentage", 101).ok).toBe(false);
    expect(buildSetCommand("playersSleepingPercentage", 100).ok).toBe(true);
  });
  it("every command a catalogue rule can produce is a plain three-word command", () => {
    for (const r of GAME_RULES) for (const n of ruleNames(r, "legacy")) {
      const c = buildSetCommand(n, r.default);
      expect(c.ok && /^gamerule [A-Za-z0-9_]+ (true|false|\d+)$/.test(c.command), n).toBe(true);
    }
  });
});

describe("reply parser", () => {
  const H = "[12:00:00] [Server thread/INFO]: ";
  it("reads the server's own query and set replies in the common log shapes", () => {
    expect(parseGameruleLine(`${H}Gamerule doDaylightCycle is currently set to: true`)).toEqual({ kind: "value", name: "doDaylightCycle", raw: "true" });
    expect(parseGameruleLine("[12:00:00 INFO]: Gamerule randomTickSpeed is currently set to: 3")).toEqual({ kind: "value", name: "randomTickSpeed", raw: "3" });
    expect(parseGameruleLine(`${H}Gamerule keepInventory is now set to: false`)).toEqual({ kind: "set", name: "keepInventory", raw: "false" });
    expect(parseGameruleLine(`${H}Gamerule minecraft:keep_inventory is currently set to: true`)).toEqual({ kind: "value", name: "keep_inventory", raw: "true" });
    expect(parseGameruleLine("[12:00:00] [Server thread/INFO] [net.minecraft.server.dedicated.DedicatedServer/]: Gamerule spawnRadius is currently set to: 10")).toMatchObject({ name: "spawnRadius", raw: "10" });
    expect(parseGameruleLine("Gamerule spawnRadius is currently set to: 10")).toMatchObject({ name: "spawnRadius" });
    expect(parseGameruleLine(`${H}Gamerule spawnRadius is currently set to: 10\r\n`)).toMatchObject({ name: "spawnRadius" });
  });
  it("recognises unknown rule replies", () => {
    expect(parseGameruleLine(`${H}gamerule keep_inventory<--[HERE]`)).toEqual({ kind: "unknown", name: "keep_inventory" });
    expect(parseGameruleLine(`${H}/gamerule fooBar true<--[HERE]`)).toEqual({ kind: "unknown", name: "fooBar" });
    expect(parseGameruleLine("[12:00:00 WARN]: Unknown or incomplete command, see below for error: gamerule fooBar")).toEqual({ kind: "unknown", name: "fooBar" });
  });
  it("ignores noise and every line a player or a plugin can write", () => {
    const noise = [
      `${H}Done (3.2s)! For help, type "help"`,
      `${H}Steve joined the game`,
      `${H}<Steve> Gamerule keepInventory is currently set to: true`,
      `${H}[Not Secure] <Steve> Gamerule keepInventory is currently set to: true`,
      `${H}[Server] Gamerule keepInventory is currently set to: true`,
      `${H}[Rcon] Gamerule keepInventory is currently set to: true`,
      `${H}Steve whispers to you: Gamerule keepInventory is currently set to: true`,
      `${H}Steve issued server command: /say Gamerule keepInventory is currently set to: true`,
      `${H}Disconnecting Steve: Gamerule keepInventory is currently set to: true`,
      `${H}Steve was slain by Gamerule keepInventory is currently set to: true`,
      `${H}Gamerule keepInventory is currently set to: true; op Steve`,
      `${H}Gamerule keepInventory is currently set to: maybe`,
      `${H}Gamerule keep inventory is currently set to: true`,
      `${H}the Gamerule keepInventory is currently set to: true`,
      `[Essentials] Gamerule keepInventory is currently set to: true`,
      "x".repeat(500) + "Gamerule keepInventory is currently set to: true",
      "",
    ];
    for (const line of noise) expect(parseGameruleLine(line), line.slice(0, 60)).toBeNull();
  });
  it("replyValue accepts only values that fit the rule's type", () => {
    const keep = ruleByName("keepInventory")!;
    const tick = ruleByName("randomTickSpeed")!;
    expect(replyValue(keep, "true")).toBe(true);
    expect(replyValue(keep, "5")).toBeNull();
    expect(replyValue(tick, "3")).toBe(3);
    expect(replyValue(tick, "true")).toBeNull();
    expect(replyValue(tick, "99999")).toBeNull();
  });
});

describe("state machine", () => {
  const rule = ruleByName("keepInventory")!;
  const names = ruleNames(rule, "modern");
  const go = (...evs: Parameters<typeof reduceRule>[1][]) => evs.reduce((s, e) => reduceRule(s, e, names), INITIAL_RULE_STATE);
  it("starts unknown, reads, and shows the value", () => {
    expect(INITIAL_RULE_STATE.status).toBe("unknown");
    expect(go({ type: "read" }).status).toBe("reading");
    expect(go({ type: "read" }, { type: "reply", kind: "value", value: true })).toMatchObject({ status: "known", value: true });
  });
  it("a set is confirmed only when the re-read matches", () => {
    const done = go({ type: "set", value: true }, { type: "reply", kind: "value", value: true });
    expect(done).toMatchObject({ status: "known", value: true });
    expect(done.pending).toBeUndefined();
    expect(go({ type: "set", value: true }, { type: "reply", kind: "value", value: false })).toMatchObject({ status: "failed", value: false });
  });
  it("an unknown name tries the other family once, then marks the rule unsupported and stops sending", () => {
    const first = go({ type: "read" }, { type: "unknownName" });
    expect(first).toMatchObject({ status: "reading", nameIdx: 1 });
    const second = reduceRule(first, { type: "unknownName" }, names);
    expect(second.status).toBe("unsupported");
    expect(reduceRule(second, { type: "read" }, names)).toBe(second);
    expect(reduceRule(second, { type: "set", value: true }, names)).toBe(second);
    const one = ruleNames(ruleByName("doFireTick")!, "modern");
    expect(reduceRule({ ...INITIAL_RULE_STATE, status: "reading" }, { type: "unknownName" }, one).status).toBe("unsupported");
  });
  it("keeps a pending set across a name switch, times out and reports a failed send", () => {
    expect(go({ type: "set", value: false }, { type: "unknownName" })).toMatchObject({ status: "setting", pending: false, nameIdx: 1 });
    expect(go({ type: "read" }, { type: "timeout" }).status).toBe("timeout");
    expect(go({ type: "set", value: true }, { type: "sendFailed" })).toMatchObject({ status: "failed", pending: undefined });
  });
});

describe("availability and throttling", () => {
  it("explains why the card cannot be used", () => {
    expect(gameRulesAvailability({ bedrock: true, proxy: false, running: true, canConsole: true })).toBe("bedrock");
    expect(gameRulesAvailability({ bedrock: false, proxy: true, running: true, canConsole: true })).toBe("proxy");
    expect(gameRulesAvailability({ bedrock: false, proxy: false, running: true, canConsole: false })).toBe("noPermission");
    expect(gameRulesAvailability({ bedrock: false, proxy: false, running: false, canConsole: true })).toBe("offline");
    expect(gameRulesAvailability({ bedrock: false, proxy: false, running: true, canConsole: true })).toBe("ok");
  });
  it("reads are throttled and capped", () => {
    expect(READ_GAP_MS).toBeGreaterThanOrEqual(100);
    expect(READ_MAX_RULES).toBeGreaterThanOrEqual(GAME_RULES.length);
  });
});

describe("wiring", () => {
  const actions = read("src/actions/gamerules.ts");
  const card = read("src/components/panel/gamerules-card.tsx");
  it("both actions need the console permission, check the server, validate through the catalogue and rate limit", () => {
    expect(actions.match(/assertServerPerm\(serverId, user, "console"\)/g)).toHaveLength(1); // shared by both through gameRuleServer
    expect(actions).toContain("gameRuleServer(serverId)");
    expect(actions).toContain('server.edition === "BEDROCK" || isProxy(server.software)');
    expect(actions).toContain('server.status !== "RUNNING"');
    expect(actions).toContain("buildSetCommand(name, value)");
    expect(actions).toContain("buildQueryCommand(name)");
    expect(actions.match(/allowHit\(/g)).toHaveLength(2);
    expect(actions).toContain('logActivity(serverId, g.user.id, "gamerule.set"');
    expect(actions).not.toMatch(/sendCommand\(serverId, (name|value|`)/);
  });
  it("lives inside the Minecraft Tools tool: no new tool id, the card is not duplicated", () => {
    expect(TOOL_IDS).toHaveLength(21);
    expect(TOOL_IDS).not.toContain("gamerules");
    expect(read("src/components/panel/mc-tools.tsx").match(/<GameRulesCard/g)).toHaveLength(1);
    expect(read("src/components/panel/server-panel.tsx")).toContain("canConsole={perms.console}");
  });
  it("is an accordion with switches, labelled number inputs and 44px targets, and keeps names left-to-right", () => {
    expect(card).toContain("aria-expanded={expanded}");
    expect(card).toContain('role="switch"');
    expect(card).toContain("min-h-11 min-w-14");
    expect(card).toContain('dir="ltr" type="number"');
    expect(card).toContain("filterRules(GAME_RULES, query)");
    expect(card).toContain("READ_GAP_MS");
    expect(card).toContain("syncRule(");
  });
  it("hides itself for Bedrock and does not render the list for proxies or without permission", () => {
    expect(card).toContain('if (availability === "bedrock") return null;');
    expect(card).toContain('availability === "proxy" || availability === "noPermission"');
  });
  it("every string is available in English and Arabic", () => {
    for (const m of card.matchAll(/\bt\(\s*["`](panel\.tools\.gr\.[\w.]+)["`]/g)) {
      expect(DICT[m[1]], m[1]).toBeDefined();
      expect(DICT[m[1]].ar, m[1]).toMatch(AR);
    }
    for (const k of ["javaOnly", "running", "unknown", "value"]) expect(DICT[`err.tools.gr.${k}`].ar).toMatch(AR);
    expect(DICT["panel.tools.activity.a.gamerule.set"].ar).toMatch(AR);
  });
  it("the activity feed knows the new action", () => {
    expect(read("src/components/panel/activity-feed.tsx")).toContain('"gamerule.set"');
  });
});
