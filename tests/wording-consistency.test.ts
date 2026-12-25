import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DICT, translate } from "@/lib/i18n-dict";

const read = (p: string) => readFileSync(p, "utf8");
const en = Object.entries(DICT).map(([k, v]) => [k, (v as { en: string }).en] as const);

describe("wording consistency (EN)", () => {
  it("dictionary uses 'Add funds' and 'top-up' casing", () => {
    for (const [k, v] of en) {
      expect(v, k).not.toMatch(/Add Funds|Top-Up|Topup|Top Up/);
    }
  });
  it("'Website Ticket' only appears as a title or button, never mid-sentence", () => {
    for (const [k, v] of en) {
      expect(v.replace(/^(Open )?Website Ticket/, ""), k).not.toMatch(/Website Ticket/);
    }
    expect(DICT["topup.hint.bank"].en).toContain("in your website ticket");
    expect(DICT["topup.intro.bank"].en).toContain("open a website ticket with your Order Code");
  });
  it("customer-facing components use the standard casing", () => {
    expect(read("src/components/wallet/topup-button.tsx")).toContain('t("wallet.addFunds")');
    expect(translate("en", "wallet.addFunds")).toBe("Add funds / Top up");
    expect(read("src/components/tickets/ticket-desk.tsx")).toContain('t("dash.tk.addFundsHint")');
    expect(translate("en", "dash.tk.addFundsHint")).toContain("Use Add funds on the Wallet page");
    for (const f of ["src/components/tickets/ticket-desk.tsx", "src/components/wallet/topup-button.tsx", "src/components/panel/grace-banner.tsx"]) {
      expect(read(f), f).not.toMatch(/Add Funds|Top-Up|Top Up/);
    }
  });
  it("legal pages use lower-case 'support ticket' mid-sentence", () => {
    for (const f of ["refunds", "terms", "privacy"]) {
      expect(read(`src/app/(store)/${f}/page.tsx`), f).not.toContain("Support Ticket");
    }
  });
  it("admin top-up wording and RBAC label", () => {
    expect(read("src/app/admin/topups/page.tsx")).toContain("Log verified manual top-up");
    expect(read("src/lib/rbac-types.ts")).not.toContain("Top-Up Desk");
  });
});
