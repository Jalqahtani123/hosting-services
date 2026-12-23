import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("globals.css", () => {
  it("has balanced braces", () => {
    const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const open = (css.match(/\{/g) ?? []).length;
    const close = (css.match(/\}/g) ?? []).length;
    expect(open).toBe(close);
  });
});
