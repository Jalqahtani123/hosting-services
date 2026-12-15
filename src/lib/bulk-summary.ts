/** Pure helpers for bulk server operations: result summary text. */

export type BulkResult = { id: string; name: string; ok: boolean; error?: string };
export type BulkAction = "restart" | "dns" | "say";

const VERB: Record<BulkAction, string> = { restart: "Restarted", dns: "Re-synced DNS for", say: "Broadcast to" };

/** "Restarted 3 of 4 — 1 failed: Alpha (Server is suspended)" */
export function bulkSummary(action: BulkAction, results: BulkResult[]): string {
  const okN = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  const base = `${VERB[action]} ${okN} of ${results.length}`;
  if (!failed.length) return base;
  const first = failed.slice(0, 2).map((f) => `${f.name} (${f.error ?? "failed"})`).join(", ");
  return `${base} — ${failed.length} failed: ${first}${failed.length > 2 ? ` +${failed.length - 2} more` : ""}`;
}

export const BULK_MAX = 50;
