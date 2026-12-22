/** Pure rules for admin wallet credits and customer email-to-email transfers. Unit-tested; no I/O here. */

/** Hard ceiling for one credit or transfer (minor units): far under the Int range of the wallet column. */
export const MAX_WALLET_MOVE_MINOR = 100_000_000;
/** ADMIN direct credits only: the most one wallet may hold (and one operation may move). Kept at 1e9 so a full-ceiling wallet can still take two max customer credits/transfers (2 * MAX_WALLET_MOVE_MINOR) without overflowing the int4 column (max 2_147_483_647). */
export const MAX_ADMIN_WALLET_MINOR = 1_000_000_000;
/** Ledger reference of free, uncapped credits and debits made by the ADMIN. */
export const ADMIN_DIRECT_REFERENCE = "ADMIN-DIRECT";
export const MAX_NOTE_LENGTH = 200;
/** Most recipients a customer keeps; the least recently used are dropped past this. */
export const MAX_SAVED_RECIPIENTS = 50;
/** Transfers one customer may start per minute (per process). */
export const TRANSFER_RATE_LIMIT = { limit: 10, windowMs: 60_000 } as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizeEmail = (v: unknown): string => (typeof v === "string" ? v.trim().toLowerCase() : "");
export const isEmail = (v: string) => v.length <= 254 && EMAIL_RE.test(v);

/** `jassem@example.com` -> `j****m@example.com`: shown to the receiving customer instead of the full address. */
export function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  if (!domain) return "an account";
  const head = local.slice(0, 1);
  const tail = local.length > 2 ? local.slice(-1) : "";
  return `${head}${"*".repeat(Math.max(2, Math.min(4, local.length - head.length - tail.length)))}${tail}@${domain}`;
}

/** Whole-major amount (string or number, at most 2 decimals) -> minor units. */
export function parseAmountMinor(raw: unknown, max: number = MAX_WALLET_MOVE_MINOR): { ok: true; minor: number } | { ok: false; error: string } {
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: "Enter an amount greater than zero" };
  const minor = Math.round(n * 100);
  if (Math.abs(minor / 100 - n) > 1e-9) return { ok: false, error: "Use at most 2 decimals" };
  if (minor < 1) return { ok: false, error: "Enter an amount greater than zero" };
  if (minor > max) return { ok: false, error: "That amount is too large for a single operation" };
  return { ok: true, minor };
}

export const cleanNote = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_LENGTH);
  return t || null;
};

export type TransferInput = { email: unknown; amountMajor: unknown; note?: unknown };

/** Shape check of a customer transfer. Who the recipient is and the balance are checked against the database. */
export function parseTransferInput(raw: TransferInput): { ok: true; email: string; amountMinor: number; note: string | null } | { ok: false; error: string } {
  const email = normalizeEmail(raw.email);
  if (!email) return { ok: false, error: "Enter the recipient's email" };
  if (!isEmail(email)) return { ok: false, error: "Enter a valid email address" };
  const amount = parseAmountMinor(raw.amountMajor);
  if (!amount.ok) return { ok: false, error: amount.error };
  return { ok: true, email, amountMinor: amount.minor, note: cleanNote(raw.note) };
}

/** A free credit given by the ADMIN: not income, so never counted as a deposit or as revenue. */
export const isAdminFreeCredit = (t: { type: string; amount: number; reference?: string | null }) => t.type === "ADMIN_ADJUSTMENT" && t.reference === ADMIN_DIRECT_REFERENCE && t.amount > 0;

export type AdminCreditInput = { email: unknown; amountMajor: unknown; direction?: unknown; note?: unknown };

/** Shape check of an admin credit / debit. A reason is required so every change is explainable in the audit log. */
export function parseAdminCreditInput(raw: AdminCreditInput): { ok: true; email: string; amountMinor: number; direction: "credit" | "debit"; note: string } | { ok: false; error: string } {
  const email = normalizeEmail(raw.email);
  if (!email) return { ok: false, error: "Enter the customer's email" };
  if (!isEmail(email)) return { ok: false, error: "Enter a valid email address" };
  const amount = parseAmountMinor(raw.amountMajor, MAX_ADMIN_WALLET_MINOR);
  if (!amount.ok) return { ok: false, error: amount.error };
  const direction = raw.direction === "debit" ? "debit" : "credit";
  const note = cleanNote(raw.note);
  if (!note) return { ok: false, error: "A reason is required for wallet changes" };
  return { ok: true, email, amountMinor: amount.minor, direction, note };
}

/** One short id shared by both ledger rows of a transfer, so they can be matched up. */
export function transferReference(random: () => string = () => globalThis.crypto.randomUUID()): string {
  return `TR-${random().replace(/-/g, "").slice(0, 10).toUpperCase()}`;
}

export const transferOutNote = (toEmail: string, note: string | null) => `Transfer to ${toEmail}${note ? `: ${note}` : ""}`;
export const transferInNote = (fromEmail: string, note: string | null) => `Transfer from ${maskEmail(fromEmail)}${note ? `: ${note}` : ""}`;

/** Transfers between customers move money around; they are neither money added nor money spent. */
export const isTransferType = (type: string) => type === "TRANSFER_IN" || type === "TRANSFER_OUT";

/** "Total added" / "Total spent" for the wallet page. Transfer rows are left out of both, and free admin credits are not "added" money (they still show in the ledger). */
export function ledgerTotals(txs: ReadonlyArray<{ type: string; amount: number; reference?: string | null }>): { deposits: number; spent: number } {
  let deposits = 0;
  let spent = 0;
  for (const t of txs) {
    if (isTransferType(t.type) || isAdminFreeCredit(t)) continue;
    if (t.amount > 0) deposits += t.amount;
    else if (t.amount < 0) spent -= t.amount;
  }
  return { deposits, spent };
}
