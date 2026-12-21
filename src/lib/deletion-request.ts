import { formatMoney } from "./money";

/** Pure rules + copy for consent-based account deletion (unit-tested). */

export type DeletionFacts = {
  /** minor units */
  walletBalance: number;
  /** minor units: money the customer has spent on servers, renewals and upgrades */
  lifetimeSpend: number;
  /** completed payments (top-ups) on record */
  paidPayments: number;
  /** servers that are not terminated / archived */
  activeServers: number;
};

export type DeletionClass = { protected: boolean; reasons: string[] };

/**
 * An account is "empty" (plain confirmation is enough) only when it has no wallet balance, no spend or payment history and
 * no active server. Anything else needs the customer's consent first.
 */
export function classifyDeletion(f: DeletionFacts): DeletionClass {
  const reasons: string[] = [];
  if (f.walletBalance > 0) reasons.push("wallet balance");
  if (f.lifetimeSpend > 0 || f.paidPayments > 0) reasons.push("lifetime spend / payment history");
  if (f.activeServers > 0) reasons.push(`${f.activeServers} active server${f.activeServers === 1 ? "" : "s"}`);
  return { protected: reasons.length > 0, reasons };
}

export const DELETION_REQUEST_TITLE = "The owner has requested to delete your account";
export const DELETION_DEFAULT_REASON = "Account removed by the owner";

export type DeletionSnapshot = { walletBalance: number; lifetimeSpend: number; activeServers: number };

/** Inbox / email text: the exact sentence, the owner's reason, what is at stake and what Agree / Decline do. */
export function deletionRequestBody(reason: string, snap: DeletionSnapshot, currency: string): string {
  return [
    "The owner has requested to delete your account.",
    `Reason: ${reason}`,
    `Remaining wallet balance: ${formatMoney(snap.walletBalance, currency)}. Lifetime value: ${formatMoney(snap.lifetimeSpend, currency)}. Active servers: ${snap.activeServers}.`,
    "Open your dashboard to Agree or Decline. Nothing is deleted unless you agree.",
  ].join("\n\n");
}

export type RequestStatus = "PENDING" | "APPROVED" | "DECLINED" | "CANCELLED";

/** A request can only be resolved while it is pending; every resolution is final. */
export function canResolve(status: RequestStatus): boolean {
  return status === "PENDING";
}
