import { describe, expect, it } from "vitest";
import { computeCapacity, computeSpots, effectiveCapacity } from "@/lib/capacity-math";
import { fromPropertiesMotd, gradientText, nearestColorCode, parseMotd, stripMotd, toPropertiesMotd } from "@/lib/motd";
import { javaCompatibility, recommendedJava } from "@/lib/java";
import { normalizeCraftyServer, parseMem, parsePlayers, newLines } from "@/lib/crafty-parse";
import { parseListOutput } from "@/lib/minecraft";
import { formatCountdown } from "@/lib/utils";
import { groupLines } from "@/lib/console-groups";
import { offlineUuid } from "@/lib/uuid";

const node = (status: string, maxSlots: number, maxRam: number, used: number[]) => ({ id: "n", name: "n", status, ...computeCapacity(maxSlots, maxRam, used.map((ramGb) => ({ ramGb }))) });

describe("strict hosting-spot lock", () => {
  it("is full at 1/1 even when RAM and slots are free", () => {
    const global = computeCapacity(10, 24, [{ ramGb: 4 }]);
    const eff = effectiveCapacity(global, [node("ONLINE", 10, 24, [4])], computeSpots(1, 1));
    expect(eff.spots).toEqual({ max: 1, used: 1, remaining: 0 });
    expect(eff.remainingSlots).toBe(0);
    expect(eff.outOfStock).toBe(true);
  });

  it("re-opens when the spot is released or the limit is raised", () => {
    const global = computeCapacity(10, 24, []);
    expect(effectiveCapacity(global, [node("ONLINE", 10, 24, [])], computeSpots(1, 0)).outOfStock).toBe(false);
    const raised = effectiveCapacity(computeCapacity(10, 24, [{ ramGb: 4 }]), [node("ONLINE", 10, 24, [4])], computeSpots(2, 1));
    expect(raised.remainingSlots).toBe(1);
  });

  it("0 spots blocks everything and spots never go negative", () => {
    expect(computeSpots(0, 3)).toEqual({ max: 0, used: 3, remaining: 0 });
  });
});

describe("MOTD studio", () => {
  it("parses colors and formats", () => {
    const segs = parseMotd("&aHello &l&cWorld");
    expect(segs[0]).toMatchObject({ text: "Hello ", color: "#55FF55", bold: false });
    expect(segs[1]).toMatchObject({ text: "World", color: "#FF5555", bold: false });
    expect(parseMotd("&lBold&rplain")[0]).toMatchObject({ bold: true });
    expect(parseMotd("&lBold&rplain")[1]).toMatchObject({ bold: false, color: "#AAAAAA" });
  });

  it("round-trips through server.properties escaping", () => {
    const v = toPropertiesMotd("&aLine one", "&eLine two");
    expect(v).toBe("\\u00A7aLine one\\n\\u00A7eLine two");
    expect(fromPropertiesMotd(v)).toEqual(["&aLine one", "&eLine two"]);
    expect(stripMotd("&a&lHi")).toBe("Hi");
  });

  it("builds gradients from the 16 classic colors", () => {
    expect(nearestColorCode("#FF4444")).toBe("c");
    expect(nearestColorCode("#B00000")).toBe("4");
    expect(nearestColorCode("#ABABAB")).toBe("7");
    const g = gradientText("Drift", "#55FFFF", "#FF55FF");
    expect(stripMotd(g)).toBe("Drift");
    expect(g.startsWith("&b")).toBe(true);
    expect(g).not.toMatch(/&[078f]/);
  });
});

describe("Java runtime", () => {
  it("recommends the right Java per Minecraft version", () => {
    expect(recommendedJava("1.21.11")).toBe(21);
    expect(recommendedJava("1.20.4")).toBe(17);
    expect(recommendedJava("1.8.9")).toBe(8);
    expect(javaCompatibility(8, "1.21.11").ok).toBe(false);
    expect(javaCompatibility(25, "1.21.11").ok).toBe(true);
    expect(javaCompatibility(21, "1.12.2").ok).toBe(false);
  });
});

describe("Crafty Controller payloads", () => {
  it("parses memory strings and player lists", () => {
    expect(parseMem("1.5GB")).toBe(1536);
    expect(parseMem("512MB")).toBe(512);
    expect(parseMem("0")).toBe(0);
    expect(parsePlayers("['Steve', 'Alex']")).toEqual(["Steve", "Alex"]);
    expect(parsePlayers("[]")).toEqual([]);
    expect(parsePlayers(["a"])).toEqual(["a"]);
  });

  it("normalizes server + stats", () => {
    const s = normalizeCraftyServer({ server_id: "uuid-1", server_name: "rumours s2" }, { running: true, crashed: false, cpu: 12.5, mem: "2GB", mem_percent: 33, online: 2, max: 49, players: "['a', 'b']", version: "Paper 1.21.11", server_port: 19135 });
    expect(s).toMatchObject({ id: "uuid-1", name: "rumours s2", running: true, cpuPercent: 12.5, memMb: 2048, players: 2, maxPlayers: 49, port: 19135 });
  });

  it("finds only new log lines in Crafty's rolling window", () => {
    expect(newLines([], ["a", "b"])).toEqual(["a", "b"]);
    expect(newLines(["a", "b", "c"], ["b", "c", "d", "e"])).toEqual(["d", "e"]);
    expect(newLines(["a", "b"], ["a", "b"])).toEqual([]);
    expect(newLines(["x"], ["y", "z"])).toEqual(["y", "z"]);
  });
});

describe("console & players", () => {
  it("parses /list output", () => {
    expect(parseListOutput("There are 2 of a max of 20 players online: Steve, Alex_2")).toEqual({ online: 2, max: 20, names: ["Steve", "Alex_2"] });
    expect(parseListOutput("There are 0 of a max of 20 players online:")).toEqual({ online: 0, max: 20, names: [] });
    expect(parseListOutput("Unknown command")).toBeNull();
  });

  it("folds stack traces under the line that caused them", () => {
    const l = (text: string, level: "info" | "warn" | "error" = "info", ts = Math.random()) => ({ ts, text, level });
    const groups = groupLines([
      l("[15:17:55 WARN]: [spark] Failed to stop profiler", "warn", 1),
      l("java.lang.IllegalStateException: Profiler job no longer active!", "error", 2),
      l("\tat me.lucko.spark.Foo(Foo.java:1)", "info", 3),
      l("\t... 7 more", "info", 4),
      l("[15:18:00 INFO]: Done", "info", 5),
    ]);
    expect(groups).toHaveLength(3);
    expect(groups[1].rest).toHaveLength(2);
    expect(groups[1].level).toBe("error");
  });

  it("matches the server's offline-mode UUIDs", () => {
    expect(offlineUuid("Notch")).toBe("b50ad385-829d-3141-a216-7e7d7539ba7f");
  });

  it("formats grace countdowns", () => {
    expect(formatCountdown((4 * 24 + 18) * 3600_000 + 120_000)).toBe("4d 18h");
    expect(formatCountdown(3 * 3600_000 + 12 * 60_000)).toBe("3h 12m");
    expect(formatCountdown(-5)).toBe("0m");
  });
});
