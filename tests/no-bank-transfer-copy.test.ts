import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const FORBIDDEN = /bank.?transfer|تحويل بنكي|التحويل البنكي|تحويلاً بنكياً/i;
/** Code identifiers are exempt by pattern, never by file: only the stored enum token BANK_TRANSFER is stripped before matching. */
const ENUM_TOKEN = /BANK_TRANSFER/g;
const ROOTS = ["src/app", "src/components", "src/lib/i18n-dict.ts", "src/lib/sections.ts", "src/lib/payment-proof.ts", "README.md", "ZIMAOS_DEPLOY.md"];

function files(p: string): string[] {
  if (!statSync(p).isDirectory()) return [p];
  return readdirSync(p).flatMap((n) => files(join(p, n)));
}

describe("customers top up through a website ticket or a Discord ticket, never a bank transfer", () => {
  it("no user-facing source mentions the old payment method (only BANK_TRANSFER identifiers are exempt)", () => {
    const hits: string[] = [];
    for (const f of ROOTS.flatMap(files)) {
      readFileSync(f, "utf8").split("\n").forEach((line, i) => {
        if (FORBIDDEN.test(line.replace(ENUM_TOKEN, ""))) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
      });
    }
    expect(hits).toEqual([]);
  });
  it("the guard really catches the old wording", () => {
    for (const s of ["Bank transfer", "bank-transfer", "التحويل البنكي", "تحويل بنكي", "تحويلاً بنكياً"]) expect(FORBIDDEN.test(s)).toBe(true);
    expect(FORBIDDEN.test("website ticket or Discord ticket")).toBe(false);
  });
});
