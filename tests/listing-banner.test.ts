import { describe, expect, it } from "vitest";
import { parseBannerUrl } from "@/lib/listing-banner";

describe("parseBannerUrl", () => {
  it("accepts https and empty", () => {
    expect(parseBannerUrl("https://x.test/a.png").url).toBe("https://x.test/a.png");
    expect(parseBannerUrl("  ")).toEqual({ url: null });
  });
  it("rejects http, junk, credentials and long urls", () => {
    expect(parseBannerUrl("http://x.test/a.png").error).toMatch(/https/);
    expect(parseBannerUrl("javascript:alert(1)").error).toBeTruthy();
    expect(parseBannerUrl("not a url").error).toBeTruthy();
    expect(parseBannerUrl("https://u:p@x.test/a.png").error).toBeTruthy();
    expect(parseBannerUrl("https://x.test/" + "a".repeat(300)).error).toBeTruthy();
  });
});
