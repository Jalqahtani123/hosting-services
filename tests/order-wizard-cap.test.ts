import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("storefront Add funds uses the customer's effective wallet cap", () => {
  it("order wizard prefers walletCap and only falls back to the global setting when it is undefined", () => {
    const w = read("src/components/order/order-wizard.tsx");
    expect(w).toContain("walletCap?: number | null;");
    expect(w).toContain("maxWalletCap: walletCap !== undefined ? walletCap : settings.maxWalletCap,");
    expect(w).not.toMatch(/maxWalletCap: settings\.maxWalletCap/);
  });
  for (const page of ["configure", "plans"]) {
    it(`${page} page passes effectiveLimits(user, settings).maxWalletCap for signed-in users`, () => {
      const src = read(`src/app/(store)/${page}/page.tsx`);
      expect(src).toContain('import { effectiveLimits } from "@/lib/limits";');
      expect(src).toContain("const walletCap = user ? effectiveLimits(user, await getSettings()).maxWalletCap : undefined;");
      expect(src).toContain("walletCap={walletCap}");
    });
  }
});
