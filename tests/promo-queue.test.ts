import { describe, expect, it } from "vitest";
import { campaignText, countdownParts, formatCountdown, isPromoLive, pickBarCampaign, type QueuedPromo } from "@/lib/promo-queue";

const now = new Date("2026-12-15T12:00:00Z");
const p = (o: Partial<QueuedPromo>): QueuedPromo => ({ code: "A", active: true, expiresAt: null, maxUses: null, uses: 0, barQueueOrder: 1, barTextEn: null, barTextAr: null, ...o });

describe("pickBarCampaign", () => {
  it("picks the lowest queue order that is live", () => {
    const r = pickBarCampaign([p({ code: "C", barQueueOrder: 3 }), p({ code: "B", barQueueOrder: 2 }), p({ code: "A", barQueueOrder: 1 })], now);
    expect(r?.code).toBe("A");
  });
  it("skips expired, used-up, inactive and unqueued", () => {
    const r = pickBarCampaign(
      [
        p({ code: "E", barQueueOrder: 1, expiresAt: new Date("2026-12-01") }),
        p({ code: "U", barQueueOrder: 2, maxUses: 5, uses: 5 }),
        p({ code: "I", barQueueOrder: 3, active: false }),
        p({ code: "N", barQueueOrder: null }),
        p({ code: "OK", barQueueOrder: 9 }),
      ],
      now,
    );
    expect(r?.code).toBe("OK");
    expect(pickBarCampaign([], now)).toBeNull();
  });
  it("isPromoLive honours exact expiry", () => {
    expect(isPromoLive(p({ expiresAt: now }), now)).toBe(false);
    expect(isPromoLive(p({ expiresAt: new Date(now.getTime() + 1000) }), now)).toBe(true);
  });
});

describe("campaignText", () => {
  it("uses own text, then settings fallback", () => {
    expect(campaignText({ barTextEn: "EN", barTextAr: "AR" }, "ar", "s", "sa")).toBe("AR");
    expect(campaignText({ barTextEn: "EN", barTextAr: null }, "ar", "s", "sa")).toBe("sa");
    expect(campaignText({ barTextEn: null, barTextAr: null }, "en", "s", null)).toBe("s");
    expect(campaignText({ barTextEn: " ", barTextAr: null }, "en", null, null)).toBeNull();
  });
});

describe("countdown", () => {
  it("formats and hits zero", () => {
    expect(formatCountdown(3_723_000)).toBe("01:02:03");
    expect(formatCountdown(2 * 86_400_000 + 5000)).toBe("2d 00:00:05");
    expect(countdownParts(-5).done).toBe(true);
    expect(formatCountdown(-1)).toBe("00:00:00");
  });
});
