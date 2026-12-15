/** Pure rules for the support triage board (drag-and-drop columns). */

export const BOARD_COLUMNS = ["OPEN", "URGENT", "TOPUP", "HOLD", "RESOLVED"] as const;
export type BoardColumn = (typeof BOARD_COLUMNS)[number];

export type BoardTicket = { status: string; priority: string; category: string; topUpCreditedAt?: string | null };

/** TOP-UP and HOLD are category filter columns; tickets cannot be dropped there. */
export const CATEGORY_COLUMNS: readonly BoardColumn[] = ["TOPUP", "HOLD"];

export function isDroppable(col: BoardColumn): boolean {
  return !CATEGORY_COLUMNS.includes(col);
}

/** Which column a ticket is listed in (category columns win; closed tickets are hidden → null). */
export function columnOf(t: BoardTicket): BoardColumn | null {
  if (t.status === "CLOSED") return null;
  if (t.category === "TOPUP" && !t.topUpCreditedAt && t.status !== "RESOLVED") return "TOPUP";
  if (t.category === "WORLD_BACKUP" && t.status !== "RESOLVED") return "HOLD";
  if (t.status === "RESOLVED") return "RESOLVED";
  if (t.priority === "URGENT") return "URGENT";
  return "OPEN";
}

export type BoardMove = { status?: "OPEN" | "RESOLVED"; priority?: "NORMAL" | "URGENT" };

/** Field changes for dropping into a column; null = not allowed. */
export function moveFor(col: BoardColumn): BoardMove | null {
  switch (col) {
    case "OPEN": return { status: "OPEN", priority: "NORMAL" };
    case "URGENT": return { priority: "URGENT" };
    case "RESOLVED": return { status: "RESOLVED" };
    default: return null;
  }
}
