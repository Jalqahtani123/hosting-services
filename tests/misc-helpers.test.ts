import { describe, expect, it } from "vitest";
import { formatDohaDay, uptimeTip } from "@/lib/uptime-tooltip";
import { completePlayer, filterCounts, isChatLine, isJoinLine, matchesFilter } from "@/lib/console-filter";
import { lastWindow, sparkPoints } from "@/lib/sparkline";
import { browserBody, newNotifications, parseNotifPrefs } from "@/lib/notif-feed";
import { serverBadgeKinds } from "@/components/ui/badges";
import { median } from "@/lib/ping-measure";

describe("uptime tooltip", () => {
  it("formats the Doha day", () => {
    expect(formatDohaDay(new Date(Date.UTC(2026, 11, 14)))).toBe("Mon 14 Dec 2026");
    expect(formatDohaDay("2026-12-14T00:00:00.000Z", "ar")).toContain("ديسمبر");
  });
  it("flags incidents below 99.5%", () => {
    expect(uptimeTip(new Date(0), 99.5).incident).toBe(false);
    const t = uptimeTip(new Date(0), 97.123);
    expect(t.pct).toBe("97.12%");
    expect(t.incident).toBe(true);
    expect(t.note).toMatch(/Incident/);
    expect(uptimeTip(new Date(0), null)).toMatchObject({ pct: "No data", incident: false, note: null });
  });
});

describe("console filters", () => {
  const g = (text: string, level: "info" | "warn" | "error" | "chat" = "info") => ({ level, head: { ts: 1, text, level } });
  it("matches joins and chat", () => {
    expect(isJoinLine("[12:00:00 INFO]: Steve joined the game")).toBe(true);
    expect(isJoinLine("Steve left the game")).toBe(true);
    expect(isChatLine("info", "[12:00:00 INFO]: <Steve> hello")).toBe(true);
    expect(isChatLine("info", "[12:00:00 INFO]: Done (3s)!")).toBe(false);
    expect(matchesFilter(g("x", "error"), "errors")).toBe(true);
    expect(matchesFilter(g("x", "warn"), "errors")).toBe(false);
  });
  it("counts", () => {
    const c = filterCounts([g("a joined the game"), g("b", "error"), g("<A> hi"), g("c", "warn")]);
    expect(c).toEqual({ all: 4, errors: 1, warnings: 1, chat: 1, joins: 1 });
  });
  it("tab completes the last word and cycles", () => {
    const names = ["Steve", "Stella", "Alex"];
    expect(completePlayer("kick St", names)?.value).toBe("kick Stella");
    expect(completePlayer("kick St", names, 1)?.value).toBe("kick Steve");
    expect(completePlayer("kick St", names, 2)?.value).toBe("kick Stella");
    expect(completePlayer("tp ", names)?.matches).toHaveLength(3);
    expect(completePlayer("kick Zed", names)).toBeNull();
    expect(completePlayer("St", names)).toBeNull();
  });
});

describe("sparkline", () => {
  it("keeps the last 60 seconds", () => {
    const s = [0, 20_000, 50_000, 80_000, 100_000].map((at) => ({ at }));
    expect(lastWindow(s, 60_000).map((x) => x.at)).toEqual([50_000, 80_000, 100_000]);
    expect(lastWindow([])).toEqual([]);
  });
  it("scales points into the box", () => {
    expect(sparkPoints([], 10, 10)).toBe("");
    const pts = sparkPoints([0, 10], 11, 11, { min: 0, max: 10 }).split(" ");
    expect(pts).toEqual(["1.0,10.0", "10.0,1.0"]);
    expect(sparkPoints([5, 5, 5], 10, 10)).not.toMatch(/NaN/);
    expect(sparkPoints([3], 10, 10)).toMatch(/^5\.0,/);
  });
});

describe("notification feed", () => {
  const item = (id: string) => ({ id, title: "t", body: "b", level: "info", link: null, createdAt: "" });
  it("first poll yields nothing, later polls only unseen ids", () => {
    expect(newNotifications(null, [item("1")])).toEqual([]);
    expect(newNotifications(new Set(["1"]), [item("1"), item("2")]).map((i) => i.id)).toEqual(["2"]);
  });
  it("parses prefs defensively and trims bodies", () => {
    expect(parseNotifPrefs('{"sound":true}')).toEqual({ sound: true, browser: false });
    expect(parseNotifPrefs("garbage")).toEqual({ sound: false, browser: false });
    expect(parseNotifPrefs(null)).toEqual({ sound: false, browser: false });
    expect(browserBody({ body: "a".repeat(300) }, 10)).toHaveLength(10);
    expect(browserBody({ body: "first\n\nsecond" })).toBe("first");
  });
});

describe("semantic badges", () => {
  it("owner of an active, live DNS pool server", () => {
    expect(serverBadgeKinds({ isOwner: true, status: "RUNNING", billingState: "ACTIVE", subdomain: "x", dnsStatus: "ACTIVE", port: 25601 })).toEqual(["OWNER", "ACTIVE", "DNS_LIVE", "POOL"]);
  });
  it("grace and suspended override active", () => {
    expect(serverBadgeKinds({ billingState: "GRACE_PERIOD" })).toContain("GRACE");
    expect(serverBadgeKinds({ status: "SUSPENDED", billingState: "GRACE_PERIOD" })).toEqual(["SUSPENDED"]);
  });
  it("CRAFTY MANAGED is staff-only", () => {
    expect(serverBadgeKinds({ provisioner: "CRAFTY" })).not.toContain("CRAFTY");
    expect(serverBadgeKinds({ provisioner: "CRAFTY", isStaffViewer: true })).toContain("CRAFTY");
    expect(serverBadgeKinds({ isStaffViewer: true })).toContain("STAFF");
  });
  it("pool is 25600-25699 only", () => {
    expect(serverBadgeKinds({ port: 25599 })).not.toContain("POOL");
    expect(serverBadgeKinds({ port: 25700 })).not.toContain("POOL");
  });
});

describe("ping median", () => {
  it("handles odd, even and empty", () => {
    expect(median([])).toBeNull();
    expect(median([30, 10, 20])).toBe(20);
    expect(median([10, 20, 30, 40])).toBe(25);
  });
});
