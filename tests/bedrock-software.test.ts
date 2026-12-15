import { describe, expect, it } from "vitest";
import { SOFTWARE_CARDS, versionsForKey } from "@/lib/plan-software";
import { SOFTWARE_KEYS } from "@/lib/plan-config";
import { SOFTWARE_INFO } from "@/lib/minecraft";

describe("native Bedrock edition choice", () => {
  it("is a selectable software card mapped to the BEDROCK software and edition", () => {
    expect(SOFTWARE_KEYS).toContain("BEDROCK");
    expect(SOFTWARE_CARDS.BEDROCK).toEqual({ software: "BEDROCK", bedrockEnabled: false });
    expect(SOFTWARE_INFO.BEDROCK.edition).toBe("BEDROCK");
  });
  it("offers Bedrock versions (not Java versions) and keeps Java the default", () => {
    expect(versionsForKey("BEDROCK")).toContain("LATEST");
    expect(versionsForKey("BEDROCK")).not.toContain("1.21.4");
    expect(SOFTWARE_CARDS.PAPER.recommended).toBe(true);
    expect(SOFTWARE_KEYS[0]).toBe("PAPER");
  });
});
