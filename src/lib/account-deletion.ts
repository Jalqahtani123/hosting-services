import { ForbiddenError } from "./rbac-types";

/** Pure rules + message builders for "Delete account permanently" (unit-tested). */

export const DELETION_REASON_MIN = 5;
export const DELETION_REASON_MAX = 500;
/** Financial history of deleted accounts is re-homed on this inert, login-less account (never deleted). */
export const DELETED_ACCOUNT_EMAIL = "deleted-accounts@deleted.invalid";
/**
 * Addresses nobody may register: the tombstone itself and anything on the reserved `.invalid` TLD (RFC 2606). Otherwise a
 * sign-up squatting DELETED_ACCOUNT_EMAIL before the first deletion would receive every deleted user's ledger and payments.
 */
export function isReservedAccountEmail(email: string): boolean {
  const e = email.trim().toLowerCase();
  return e === DELETED_ACCOUNT_EMAIL || e.endsWith(".invalid");
}

/** The tombstone's state, re-applied on every deletion so it can never be (or become) a usable login. */
export const TOMBSTONE_LOCK = { name: "Deleted account", role: "USER", status: "SUSPENDED", isActive: false, passwordHash: null, totpEnabled: false } as const;

export const DELETION_EMAIL_SUBJECT = "Your DriftPVP Hosting account was deleted";

export function normalizeDeletionReason(raw: unknown): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
  if (reason.length < DELETION_REASON_MIN) return { ok: false, error: `Give an Admin Reason of at least ${DELETION_REASON_MIN} characters` };
  if (reason.length > DELETION_REASON_MAX) return { ok: false, error: `The Admin Reason can be at most ${DELETION_REASON_MAX} characters` };
  return { ok: true, reason };
}

/** The text sent over every channel (email body and Discord DM). Always contains the reason. */
export function deletionNoticeText(reason: string): string {
  return `Your DriftPVP Hosting account was permanently deleted by an administrator. Reason: ${reason}`;
}

export function buildDeletionEmail(reason: string): { subject: string; text: string } {
  return { subject: DELETION_EMAIL_SUBJECT, text: deletionNoticeText(reason) };
}

/**
 * Who can be deleted: never yourself, never the root owner, never any ADMIN (single-admin lock).
 * Throws ForbiddenError with the refusal reason.
 */
export function assertCanDeleteUser(actor: { id: string; role: string }, target: { id: string; role: string; email?: string }, rootId: string | null): void {
  if (actor.role !== "ADMIN") throw new ForbiddenError("403 Forbidden: only the Admin can delete accounts");
  if (target.id === actor.id) throw new ForbiddenError("You cannot delete your own account");
  if (target.id === rootId) throw new ForbiddenError("403 Forbidden: the Owner account cannot be deleted");
  if (target.email === DELETED_ACCOUNT_EMAIL) throw new ForbiddenError("This system account cannot be deleted");
  if (target.role === "ADMIN") throw new ForbiddenError("403 Forbidden: an Admin account cannot be deleted");
}

export type DeletionChannel = { channel: "email" | "discord"; attempted: boolean; delivered: boolean; note?: string };

export function summarizeChannels(channels: DeletionChannel[]): string {
  const ok = channels.filter((c) => c.delivered).map((c) => c.channel);
  return ok.length ? `Notified by ${ok.join(" + ")}` : "User could not be notified (no working channel)";
}
