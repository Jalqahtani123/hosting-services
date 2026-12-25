import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const board = readFileSync("src/components/dashboard/dashboard-board.tsx", "utf8");
const card = readFileSync("src/components/dashboard/server-card.tsx", "utf8");

describe("dashboard 360px horizontal overflow", () => {
  it("lets server cards shrink inside the grid (grid items default to min-width:auto)", () => {
    expect(card).toMatch(/className="card lift group min-w-0 p-4/);
    expect(board).toContain('<SortableItem key={sid} id={`srv:${sid}`} className="min-w-0">');
  });
  it("lets the quick console server picker shrink next to the title", () => {
    expect(board).toContain('className="input !w-auto min-w-0 max-w-[45%] !py-1 text-xs"');
  });
  it("does not hide overflow on the page container", () => {
    expect(readFileSync("src/app/layout.tsx", "utf8")).not.toContain("overflow-x-hidden");
  });
});
