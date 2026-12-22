import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(__dirname, "..", "src/components/ui/primitives.tsx"), "utf8");
const trap = src.slice(src.indexOf("function useFocusTrap"), src.indexOf("export const MODAL_BACKDROP_CLASS"));
const modal = src.slice(src.indexOf("export function Modal"), src.indexOf("export function Drawer"));

describe("focus trap: focus return and focus in", () => {
  it("backdrop press closes only when it targets the backdrop and prevents the default focus shift", () => {
    expect(modal).toContain("e.target !== e.currentTarget");
    expect(modal).toContain("e.preventDefault();");
    expect(modal).not.toContain("onMouseDown={onClose}");
    expect(modal).toContain("onMouseDown={(e) => e.stopPropagation()}");
  });
  it("focus-in retries for a bounded time and is cancelled on cleanup", () => {
    expect(src).toMatch(/const FOCUS_RETRY_MS = \d+;/);
    expect(trap).toContain("Date.now() - started < FOCUS_RETRY_MS");
    expect(trap).toContain("el?.contains(document.activeElement)");
    expect(trap).not.toContain("if (!el ||");
    expect(trap).toContain("clearTimeout(t);");
  });
  it("restore falls back to a connected focusable ancestor, ignores body, and never throws", () => {
    expect(trap).toContain("active !== document.body");
    expect(trap).toContain("previous?.isConnected");
    expect(trap).toContain("n.isConnected");
    expect(trap).toMatch(/try \{[\s\S]*if \(target\) target\.focus\(\);[\s\S]*\} catch/);
  });
  it("with no restore target, focus left inside the closing box is blurred, not forced to body", () => {
    expect(trap).toContain("box.current?.contains(document.activeElement)");
    expect(trap).toContain(".blur()");
    expect(trap).not.toContain("document.body.focus");
  });
  it("effect deps stay [open, box] and onClose is read through the ref", () => {
    expect(trap).toContain("}, [open, box]);");
    expect(trap).toContain("closeRef.current();");
  });
});
