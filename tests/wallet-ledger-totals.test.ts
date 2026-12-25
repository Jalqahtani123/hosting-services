import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isTransferType, ledgerTotals } from "@/lib/wallet-transfer";
import { translate } from "@/lib/i18n-dict";

const tx = (type: string, amount: number) => ({ type, amount });

describe("ledgerTotals (wallet page: Total added / Total spent)", () => {
  const ledger = [
    tx("DEPOSIT", 10_000),
    tx("ADMIN_ADJUSTMENT", 2_500),
    tx("REFERRAL_BONUS", 500),
    tx("SERVER_PURCHASE", -4_000),
    tx("RENEWAL", -1_000),
    tx("TRANSFER_IN", 7_000),
    tx("TRANSFER_OUT", -3_000),
  ];

  it("leaves TRANSFER_IN and TRANSFER_OUT out of both totals", () => {
    expect(ledgerTotals(ledger)).toEqual({ deposits: 13_000, spent: 5_000 });
  });

  it("is unchanged by adding any number of transfers", () => {
    const without = ledger.filter((t) => !isTransferType(t.type));
    const withMore = [...ledger, tx("TRANSFER_IN", 99_999), tx("TRANSFER_OUT", -88_888)];
    expect(ledgerTotals(withMore)).toEqual(ledgerTotals(without));
  });

  it("a ledger of only transfers adds up to zero", () => {
    expect(ledgerTotals([tx("TRANSFER_IN", 500), tx("TRANSFER_OUT", -200)])).toEqual({ deposits: 0, spent: 0 });
  });

  it("does not modify or drop the rows it is given", () => {
    const rows = ledger.map((t) => ({ ...t }));
    ledgerTotals(rows);
    expect(rows).toEqual(ledger);
    expect(rows).toHaveLength(7);
  });

  it("only the two transfer types are excluded", () => {
    for (const t of ["DEPOSIT", "SERVER_PURCHASE", "RENEWAL", "REFUND", "ADMIN_ADJUSTMENT", "UPGRADE", "REFERRAL_BONUS"]) expect(isTransferType(t)).toBe(false);
    expect(isTransferType("TRANSFER_IN")).toBe(true);
    expect(isTransferType("TRANSFER_OUT")).toBe(true);
  });
});

describe("wallet page wiring", () => {
  const page = readFileSync("src/app/dashboard/(main)/wallet/page.tsx", "utf8");

  it("computes the totals with ledgerTotals over every row", () => {
    expect(page).toContain("ledgerTotals(txs)");
  });

  it("still lists every row, transfers included, in the ledger and labels both transfer types", () => {
    expect(page).toContain("{txs.map((x) => (");
    expect(page).toContain("\"TRANSFER_OUT\", \"TRANSFER_IN\"");
    expect(translate("en", "wallet.type.TRANSFER_OUT")).toBe("Transfer sent");
    expect(translate("en", "wallet.type.TRANSFER_IN")).toBe("Transfer received");
    // the ledger is not fed from a filtered copy
    expect(page).not.toMatch(/\.filter\([^)]*TRANSFER/);
  });
});
