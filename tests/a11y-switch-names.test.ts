import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd(), "src");
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}
const files = walk(root);
/** The opening tag text starting at `idx` (up to the matching `>` outside braces). */
function openingTag(s: string, idx: number): string {
  let depth = 0;
  for (let i = idx; i < s.length; i++) {
    const c = s[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0 && s[i - 1] !== "=") return s.slice(idx, i + 1);
  }
  return s.slice(idx);
}

describe("every switch has an accessible name", () => {
  it("each <Toggle> / <OptimisticToggle> passes label or ariaLabel", () => {
    const bad: string[] = [];
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/<(?:Optimistic)?Toggle\b/g)) {
        const tag = openingTag(s, m.index!);
        if (!/\blabel=|\bariaLabel=|\{\.\.\./.test(tag)) bad.push(`${f.slice(root.length)}: ${tag.slice(0, 80)}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it("hand-rolled role=switch elements carry aria-label / aria-labelledby", () => {
    const bad: string[] = [];
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      for (const m of s.matchAll(/role="switch"/g)) {
        const start = s.lastIndexOf("<", m.index!);
        const tag = openingTag(s, start);
        // Toggle itself names via aria-label / aria-labelledby props.
        if (!/aria-label(?:ledby)?=/.test(tag)) bad.push(f.slice(root.length));
      }
    }
    expect(bad).toEqual([]);
  });
  it("Toggle names itself from its visible label and Drawer is labelled by its title", () => {
    const s = readFileSync(join(root, "components/ui/primitives.tsx"), "utf8");
    expect(s).toContain("aria-labelledby={!ariaLabel && label ? labelId : undefined}");
    expect(s).toContain("aria-labelledby={titleId}");
  });
});
