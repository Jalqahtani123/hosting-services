import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const BRAND = /apple\s?pay|google\s?pay/i;
// Stored ledger note text (existing database rows use it); not site copy.
const ALLOWED = new Set([join("src", "lib", "payments.ts")]);

function walk(p: string, out: string[] = []): string[] {
  let st;
  try { st = statSync(p); } catch { return out; }
  if (st.isDirectory()) for (const f of readdirSync(p)) walk(join(p, f), out);
  else out.push(p);
  return out;
}

describe("site text does not name Apple Pay or Google Pay", () => {
  it("src, README.md and e2e are free of the names", () => {
    const files = [...walk("src"), ...walk("e2e"), "README.md"].filter((f) => !ALLOWED.has(f));
    const hits = files.filter((f) => BRAND.test(readFileSync(f, "utf8")));
    expect(hits).toEqual([]);
  });
});
