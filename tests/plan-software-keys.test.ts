import { describe, expect, it } from "vitest";
import { softwareKeyFor } from "@/lib/plan-software";
import { DEFAULT_ALLOWED_SOFTWARE } from "@/lib/plan-config";

describe("softwareKeyFor", () => {
  it.each(["PAPER", "PURPUR", "VANILLA", "FABRIC", "FORGE", "BEDROCK", "VELOCITY", "BUNGEECORD"])("maps %s to its own card", (s) => {
    expect(softwareKeyFor(s)).toBe(s);
  });

  it("maps a Bedrock-edition Paper preset to the Geyser card", () => {
    expect(softwareKeyFor("PAPER", "BEDROCK")).toBe("BEDROCK_GEYSER");
    expect(softwareKeyFor("PAPER", "JAVA")).toBe("PAPER");
  });

  it("returns null for software with no configurator card", () => {
    expect(softwareKeyFor("NEOFORGE")).toBeNull();
    expect(softwareKeyFor("NOPE")).toBeNull();
  });

  it("proxies stay opt-in by default", () => {
    expect(DEFAULT_ALLOWED_SOFTWARE).not.toContain("VELOCITY");
    expect(DEFAULT_ALLOWED_SOFTWARE).not.toContain("BUNGEECORD");
  });
});
