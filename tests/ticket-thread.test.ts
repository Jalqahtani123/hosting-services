import { describe, expect, it } from "vitest";
import { latestCreatedAt, mergeMessages, nextPollDelay, POLL_ACTIVE_MS, POLL_HIDDEN_MS, POLL_IDLE_AFTER, POLL_IDLE_MS } from "@/lib/ticket-thread";

const m = (id: string, createdAt: string) => ({ id, body: id, isStaff: false, createdAt, author: "a" });

describe("mergeMessages", () => {
  it("returns the same array when nothing is new (no needless re-render)", () => {
    const base = [m("a", "2026-01-01T00:00:00.000Z")];
    expect(mergeMessages(base, [])).toBe(base);
    expect(mergeMessages(base, [m("a", "2026-01-01T00:00:00.000Z")])).toBe(base);
  });
  it("adds new messages once and keeps chronological order", () => {
    const base = [m("a", "2026-01-01T00:00:01.000Z"), m("c", "2026-01-01T00:00:03.000Z")];
    const out = mergeMessages(base, [m("b", "2026-01-01T00:00:02.000Z"), m("b", "2026-01-01T00:00:02.000Z")]);
    expect(out.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});

describe("latestCreatedAt", () => {
  it("is null for an empty thread and the newest timestamp otherwise", () => {
    expect(latestCreatedAt([])).toBeNull();
    expect(latestCreatedAt([m("a", "2026-01-01T00:00:01.000Z"), m("b", "2026-01-01T00:00:05.000Z"), m("c", "2026-01-01T00:00:02.000Z")])).toBe("2026-01-01T00:00:05.000Z");
  });
});

describe("nextPollDelay", () => {
  it("polls every 3 s while active, slows when idle, and is slowest in a hidden tab", () => {
    expect(nextPollDelay(0, false)).toBe(POLL_ACTIVE_MS);
    expect(nextPollDelay(POLL_IDLE_AFTER - 1, false)).toBe(POLL_ACTIVE_MS);
    expect(nextPollDelay(POLL_IDLE_AFTER, false)).toBe(POLL_IDLE_MS);
    expect(nextPollDelay(0, true)).toBe(POLL_HIDDEN_MS);
    expect(POLL_ACTIVE_MS).toBeLessThanOrEqual(3000);
  });
});
