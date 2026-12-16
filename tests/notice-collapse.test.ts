import { describe, expect, it } from "vitest";
import { collapseReadyNotices, plainNoticeTitle } from "@/lib/alert-rules";

const n = (id: string, title: string, createdAt = "2026-12-10T10:00:00Z"): { id: string; title: string; body: string; level: string; link: string | null; createdAt: string; ids?: string[] } => ({ id, title, body: "b", level: "success", link: `/dashboard/servers/${id}`, createdAt });

describe("collapseReadyNotices", () => {
  it("strips leading emoji from titles", () => {
    expect(plainNoticeTitle("✅ Yay is ready")).toBe("Yay is ready");
    expect(plainNoticeTitle("Plain")).toBe("Plain");
  });
  it("leaves a single ready notice alone apart from the emoji", () => {
    const out = collapseReadyNotices([n("a", "✅ Alpha is ready"), n("x", "Payment overdue")]);
    expect(out.map((o) => o.title)).toEqual(["Alpha is ready", "Payment overdue"]);
    expect(out[0].ids).toBeUndefined();
  });
  it("merges several ready notices into one line that remembers every id", () => {
    const out = collapseReadyNotices([n("a", "✅ Alpha is ready"), n("x", "Payment overdue"), n("b", "✅ Beta is ready", "2026-12-12T10:00:00Z"), n("c", "✅ Gamma is ready")]);
    expect(out.map((o) => o.title)).toEqual(["3 servers ready", "Payment overdue"]);
    expect(out[0].ids).toEqual(["a", "b", "c"]);
    expect(out[0].id).toBe("b");
  });
});
