import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const board = readFileSync("src/components/dashboard/dashboard-board.tsx", "utf8");

describe("dashboard summary row", () => {
  it("only claims an exact open-ticket count while the loaded ticket list is not full", () => {
    expect(board).toContain("const ticketsComplete = props.tickets.length < 5;");
    expect(board).toContain('ticketsComplete ? t("dash.board.openTickets") : t("dash.board.recentOpenTickets")');
  });
  it("never renders a dead #your-servers anchor when the user has no servers", () => {
    expect(board).toContain('href: noServers ? null : "#your-servers"');
    expect(board).toContain("m.href ? (");
    expect(board).toContain('<section id="your-servers"');
  });
});
