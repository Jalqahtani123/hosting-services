/**
 * Pure helpers for the wallet top-up & card audit. PCI: only the last 4 digits and the brand of a card are ever
 * stored. A full card number (PAN) or CVV is never accepted, persisted or logged.
 */

export const LAST4_RE = /^\d{4}$/;

export type CreditStatus = "PAID_CREDITED" | "PAID_UNCREDITED" | "PENDING" | "FAILED";

export function isValidLast4(v: unknown): v is string {
  return typeof v === "string" && LAST4_RE.test(v);
}

/**
 * Pulls the last four digits out of a masked card string such as "•••• 1234", "**** **** **** 1234" or "4111111111111111".
 * Returns null unless the value ends in four digits. Only these four digits leave this function; the rest is discarded.
 */
export function extractLast4(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const digits = String(raw).replace(/[\s\-•*·xX.]/g, "");
  const m = /(\d{4})$/.exec(digits);
  return m ? m[1] : null;
}

const KNOWN_BRANDS = ["visa", "mastercard", "amex", "discover", "diners", "jcb", "unionpay", "naps", "maestro", "mada"] as const;

/** Normalises a brand label to a short lowercase token, or null when unusable. */
export function normalizeBrand(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const b = raw.trim().toLowerCase().replace(/[^a-z]/g, "");
  if (!b) return null;
  if (b === "americanexpress") return "amex";
  if (b === "dinersclub") return "diners";
  return (KNOWN_BRANDS as readonly string[]).includes(b) ? b : b.slice(0, 20);
}

export type CardInfo = { last4: string | null; brand: string | null };

/** Stripe PaymentIntent -> latest charge -> payment_method_details.card. */
export function cardFromStripeCharge(charge: unknown): CardInfo {
  const card = (charge as { payment_method_details?: { card?: { last4?: unknown; brand?: unknown } } } | null)?.payment_method_details?.card;
  return { last4: isValidLast4(card?.last4) ? card.last4 : null, brand: normalizeBrand(card?.brand) };
}

/** SkipCash status/webhook payload: any masked card number field, plus an optional card scheme. */
export function cardFromSkipCash(payload: unknown): CardInfo {
  const o = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
  const num = o.CardNumber ?? o.cardNumber ?? o.MaskedCardNumber ?? o.maskedCardNumber;
  const brand = o.CardType ?? o.cardType ?? o.CardBrand ?? o.cardBrand ?? o.Scheme ?? o.scheme;
  return { last4: extractLast4(num), brand: normalizeBrand(brand) };
}

/** "visa" + "1234" -> "Visa •••• 1234" (null when no card is known). */
export function maskedCardLabel(last4: string | null | undefined, brand: string | null | undefined): string {
  if (!isValidLast4(last4)) return "—";
  const b = brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : "Card";
  return `${b} •••• ${last4}`;
}

export type TopupFilter = "all" | "uncredited";

export type ParsedSearch = { last4: string | null; text: string; amountMinor: number | null };

/** Search accepts "•••• 1234", "1234", an e-mail / username fragment, a QAR amount ("50", "50.5") or a reference. */
export function parseTopupSearch(q: string | undefined | null): ParsedSearch {
  const text = (q ?? "").trim();
  if (!text) return { last4: null, text: "", amountMinor: null };
  const unmasked = text.replace(/[\s•*·xX-]/g, "");
  const last4 = LAST4_RE.test(unmasked) ? unmasked : null;
  const amt = /^\d+(\.\d{1,2})?$/.test(text.replace(/\s*(QAR)?$/i, "")) ? Math.round(parseFloat(text.replace(/\s*(QAR)?$/i, "")) * 100) : null;
  return { last4, text, amountMinor: amt !== null && Number.isFinite(amt) && amt > 0 ? amt : null };
}

export type TopupRow = {
  providerRef: string;
  amount: number;
  cardLast4: string | null;
  creditStatus: CreditStatus;
  user: { email: string; name: string | null };
};

/** In-memory twin of the SQL filter, used for tests and to document the semantics. */
export function matchesTopupSearch(row: TopupRow, q: string | undefined | null, filter: TopupFilter = "all"): boolean {
  if (filter === "uncredited" && row.creditStatus !== "PAID_UNCREDITED") return false;
  const p = parseTopupSearch(q);
  if (!p.text) return true;
  const t = p.text.toLowerCase();
  return (
    (p.last4 !== null && row.cardLast4 === p.last4) ||
    (p.amountMinor !== null && row.amount === p.amountMinor) ||
    row.user.email.toLowerCase().includes(t) ||
    (row.user.name ?? "").toLowerCase().includes(t) ||
    row.providerRef.toLowerCase().includes(t)
  );
}

/** Prisma `where` equivalent of matchesTopupSearch. */
export function buildTopupWhere(q: string | undefined | null, filter: TopupFilter) {
  const p = parseTopupSearch(q);
  const or = p.text
    ? [
        ...(p.last4 ? [{ cardLast4: p.last4 }] : []),
        ...(p.amountMinor !== null ? [{ amount: p.amountMinor }] : []),
        { providerRef: { contains: p.text, mode: "insensitive" as const } },
        { user: { is: { email: { contains: p.text, mode: "insensitive" as const } } } },
        { user: { is: { name: { contains: p.text, mode: "insensitive" as const } } } },
      ]
    : null;
  return { ...(filter === "uncredited" ? { creditStatus: "PAID_UNCREDITED" as const } : {}), ...(or ? { OR: or } : {}) };
}

/** Reference for a manually logged top-up: trimmed, 4-80 chars, no control characters. */
export function validateManualReference(ref: string): string | null {
  const r = ref.trim();
  if (r.length < 4 || r.length > 80 || /[\u0000-\u001f]/.test(r)) return null;
  if (containsCardNumber(r)) return null;
  return r;
}

/**
 * True when the text holds 13+ digits in one run, however they are separated: any non-alphanumeric character (space, dash, dot,
 * slash, underscore, ...) joins digits, and any Unicode decimal digit counts (full-width, Arabic-Indic, Persian, ...).
 * Letters break a run. Deliberately stricter than a Luhn check: no Luhn test is applied, so any long digit run is refused.
 */
export function containsCardNumber(text: string): boolean {
  for (const m of text.normalize("NFKC").matchAll(/\p{Nd}(?:[^\p{L}\p{N}]*\p{Nd})*/gu)) {
    if ((m[0].match(/\p{Nd}/gu) ?? []).length >= 13) return true;
  }
  return false;
}
