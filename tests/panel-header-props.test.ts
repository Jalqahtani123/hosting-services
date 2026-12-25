import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * `status` is also a DOM global (window.status). If PanelHeader stops destructuring it, TypeScript still
 * compiles (the global is typed) but the server render throws ReferenceError and the browser sees "".
 */
describe("PanelHeader props", () => {
  const src = readFileSync("src/components/panel/header.tsx", "utf8");
  it("destructures status, which the power and lock state read", () => {
    const head = src.slice(src.indexOf("export function PanelHeader({"), src.indexOf("}: {", src.indexOf("export function PanelHeader({")));
    expect(head).toMatch(/\bstatus,/);
    expect(src).toMatch(/const running = status === "RUNNING"/);
  });
});
