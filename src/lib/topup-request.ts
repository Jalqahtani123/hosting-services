import { formatMoney } from "./money";

/** Pure rules, codes and message builders for manual (bank transfer / Discord ticket) wallet top-ups. Unit-tested. */

export const TOPUP_METHODS = ["BANK_TRANSFER", "DISCORD_TICKET"] as const;
export type TopupMethodKey = (typeof TOPUP_METHODS)[number];
export const TOPUP_METHOD_LABEL: Record<TopupMethodKey, string> = { BANK_TRANSFER: "Bank transfer", DISCORD_TICKET: "Discord ticket" };

/** 32 look-alike-free characters (no I, O, 0, 1): 32^4 ≈ 1M codes, quoted by hand in a ticket. */
export const TOPUP_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const TOPUP_CODE_RE = /^DP-[A-HJ-NP-Z2-9]{4}$/;

type RandomBytes = (n: number) => Uint8Array;
const defaultBytes: RandomBytes = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** `DP-XXXX`. 256 is a multiple of 32, so `byte % 32` is unbiased. */
export function generateTopupCode(bytes: RandomBytes = defaultBytes): string {
  const b = bytes(4);
  let out = "DP-";
  for (let i = 0; i < 4; i++) out += TOPUP_CODE_ALPHABET[b[i] % TOPUP_CODE_ALPHABET.length];
  return out;
}

export const MAX_PENDING_PER_USER = 5;
/** Hard ceiling for one approval (minor units): far under the Int range of the wallet column. */
export const MAX_APPROVE_MINOR = 100_000_000;

export type TopupInput = { method: unknown; amountMajor?: unknown; askInTicket?: unknown };

/** Shape check only (who may ask for how much is decided against the customer's limits in the action). */
export function parseTopupInput(raw: TopupInput): { ok: true; method: TopupMethodKey; amountMinor: number | null } | { ok: false; error: string } {
  if (typeof raw.method !== "string" || !(TOPUP_METHODS as readonly string[]).includes(raw.method)) return { ok: false, error: "Choose bank transfer or Discord ticket" };
  const method = raw.method as TopupMethodKey;
  if (raw.askInTicket === true) return { ok: true, method, amountMinor: null };
  const n = typeof raw.amountMajor === "number" ? raw.amountMajor : typeof raw.amountMajor === "string" && raw.amountMajor.trim() !== "" ? Number(raw.amountMajor) : NaN;
  if (!Number.isFinite(n) || n <= 0) return { ok: false, error: "Enter an amount, or choose Ask in ticket" };
  const minor = Math.round(n * 100);
  if (Math.abs(minor / 100 - n) > 1e-9) return { ok: false, error: "Use at most 2 decimals" };
  if (minor > MAX_APPROVE_MINOR) return { ok: false, error: "That amount is too large for a single request" };
  return { ok: true, method, amountMinor: minor };
}

export const amountLabel = (amountMinor: number | null, currency: string) => (amountMinor === null ? "To be agreed in the ticket" : formatMoney(amountMinor, currency));

/** What the customer pastes into their Discord ticket. */
export function discordTicketMessage(i: { code: string; email: string; amountMinor: number | null; method: TopupMethodKey; currency: string }): string {
  return [
    "Hi! I'd like to top up my wallet.",
    `Order Code: ${i.code}`,
    `Email: ${i.email}`,
    `Amount: ${amountLabel(i.amountMinor, i.currency)}`,
    `Method: ${TOPUP_METHOD_LABEL[i.method]}`,
  ].join("\n");
}

/** Label for a row in "Your recent requests": each row is named by its own method, and a bank-transfer row never mentions Discord. */
export const topupRowLabel = (method: TopupMethodKey, hasWebsiteTicket: boolean) =>
  method === "BANK_TRANSFER" ? (hasWebsiteTicket ? "Bank transfer · Website ticket" : "Bank transfer") : TOPUP_METHOD_LABEL[method];

/** Shown wherever a request is confirmed: the website ticket does not replace the Discord check. */
export const DISCORD_VERIFICATION_NOTE = "Discord ticket verification is still required either way before your wallet is credited.";

export const topupTicketSubject = (code: string) => `Top-up ${code}`;
export const supportTicketUrl = (ticketId: number) => `/dashboard/support?ticket=${ticketId}`;

/** Pre-filled subject and first message for the website ticket that goes with a top-up request. */
export function websiteTicketContent(i: { code: string; email: string; amountMinor: number | null; method: TopupMethodKey; currency: string }): { subject: string; body: string } {
  return {
    subject: topupTicketSubject(i.code),
    body: [
      "Hi! I'd like to top up my wallet.",
      `Order Code: ${i.code}`,
      `Email: ${i.email}`,
      `Amount: ${amountLabel(i.amountMinor, i.currency)}`,
      `Method: ${TOPUP_METHOD_LABEL[i.method]}`,
      "",
      DISCORD_VERIFICATION_NOTE,
    ].join("\n"),
  };
}

/** The rich embed posted to the top-ups webhook the moment a request is created. */
export function topupEmbed(i: { code: string; name: string | null; email: string; amountMinor: number | null; method: TopupMethodKey; currency: string; adminUrl: string }) {
  return {
    title: `New top-up request ${i.code}`,
    description: `A customer asked to top up their wallet. Nothing is credited until an admin approves it.\n[Open the admin panel](${i.adminUrl})`,
    color: 0xf59e0b,
    fields: [
      { name: "Order Code", value: i.code, inline: true },
      { name: "Status", value: "PENDING", inline: true },
      { name: "Method", value: TOPUP_METHOD_LABEL[i.method], inline: true },
      { name: "Customer", value: `${i.name ? `${i.name}\n` : ""}${i.email}` },
      { name: "Requested Amount", value: amountLabel(i.amountMinor, i.currency), inline: true },
      { name: "Review", value: i.adminUrl },
    ],
  };
}

export type TopupStatus = "PENDING" | "APPROVED" | "REJECTED";
/** Only a pending request can be approved or rejected; every resolution is final. */
export const canResolveTopup = (s: TopupStatus) => s === "PENDING";
