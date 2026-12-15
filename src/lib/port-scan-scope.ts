import type { PortRow } from "./port-scan-core";
import type { StaffServerWhere } from "./staff-server-access";

/**
 * Restricts a port scan to the servers a staff member may reach. Rows are kept only when at least one claim
 * belongs to an allowed server, and only those claims survive (other servers' names never leave the server).
 * Unrestricted viewers (`{}`) get the rows untouched.
 */
export function scopePortRows(rows: PortRow[], filter: StaffServerWhere): PortRow[] {
  if (!("id" in filter)) return rows;
  const allowed = new Set(filter.id.in);
  return rows
    .map((r) => ({ ...r, claims: r.claims.filter((c) => c.serverId && allowed.has(c.serverId)) }))
    .filter((r) => r.claims.length > 0)
    .map((r) => ({ ...r, conflict: false }));
}
