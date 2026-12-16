/**
 * Pure, client-safe description of the online payment gateways and which of them are usable.
 * No I/O in here: the server passes `process.env` to `availableGateways`, the result (a plain array)
 * is what gets handed to client components.
 */

export type GatewayId = "STRIPE" | "SKIPCASH";

/** Smallest online payment we ever accept: 10 QAR in minor units (1 QAR = 100). */
export const MIN_ONLINE_PAYMENT = 1000;
/** Hard ceiling for one online payment (50,000 QAR), applied on top of the configurable per-customer limits. */
export const MAX_ONLINE_PAYMENT = 5_000_000;
/** Wallet credits from online gateways are always in Qatari riyal. */
export const GATEWAY_CURRENCY = "QAR";

export type GatewayEnv = Record<string, string | undefined>;

function has(env: GatewayEnv, key: string): boolean {
  const v = env[key]?.trim() ?? "";
  // Template placeholders from .env.example (sk_test_your_copied_key_here, whsec_your_copied_secret_here) do not count as keys.
  return v.length > 0 && !/your_copied|_here$/i.test(v);
}

export function stripeKeysPresent(env: GatewayEnv): boolean {
  return has(env, "STRIPE_SECRET_KEY") && has(env, "STRIPE_WEBHOOK_SECRET");
}

export function skipCashKeysPresent(env: GatewayEnv): boolean {
  return has(env, "SKIPCASH_CLIENT_ID") && has(env, "SKIPCASH_KEY_ID") && has(env, "SKIPCASH_KEY_SECRET") && has(env, "SKIPCASH_WEBHOOK_SECRET");
}

/** Gateways whose API keys are all set, in display order. Empty = no online payments yet. */
export function availableGateways(env: GatewayEnv): GatewayId[] {
  const out: GatewayId[] = [];
  if (stripeKeysPresent(env)) out.push("STRIPE");
  if (skipCashKeysPresent(env)) out.push("SKIPCASH");
  return out;
}

export const GATEWAY_INFO: Record<GatewayId, { label: string; methods: string; blurb: string }> = {
  STRIPE: {
    label: "Apple Pay / Google Pay",
    methods: "pay on Stripe's secure page, cards work too",
    blurb: "Pay securely on Stripe's checkout page. Apple Pay and Google Pay appear automatically on supported devices.",
  },
  SKIPCASH: {
    label: "NAPS / Visa / Mastercard",
    methods: "NAPS debit cards, Visa and Mastercard",
    blurb: "Pay on SkipCash's secure Qatar payment page with your NAPS debit card, Visa or Mastercard.",
  },
};

export const NO_GATEWAY_NOTICE = "Online payment gateway awaiting API keys";

/** Error text for an amount outside the online-payment bounds (null = fine). Amounts are minor units. */
export function onlineAmountError(amount: number, opts: { min: number; maxOrder: number | null; maxWalletCap: number | null; balance: number; currency: string; format: (minor: number, currency: string) => string }): string | null {
  const { currency, format } = opts;
  if (!Number.isInteger(amount) || amount <= 0) return "Enter the amount you want to add";
  const min = Math.max(opts.min, MIN_ONLINE_PAYMENT);
  if (amount < min) return `Minimum top-up is ${format(min, currency)}`;
  const max = opts.maxOrder === null ? MAX_ONLINE_PAYMENT : Math.min(opts.maxOrder, MAX_ONLINE_PAYMENT);
  if (amount > max) return `A single top-up can be at most ${format(max, currency)}`;
  if (opts.maxWalletCap !== null && opts.balance + amount > opts.maxWalletCap) {
    return `Your wallet can hold at most ${format(opts.maxWalletCap, currency)}. You can add up to ${format(Math.max(0, opts.maxWalletCap - opts.balance), currency)} right now.`;
  }
  return null;
}

/** Wallet transactions credited by a gateway carry `reference = "<PROVIDER>:<provider ref>"` (older Stripe credits carry the bare `cs_…` id). */
export function parseGatewayReference(reference: string | null | undefined): { provider: GatewayId; ref: string } | null {
  if (!reference) return null;
  const m = /^(STRIPE|SKIPCASH):(.+)$/.exec(reference);
  if (m) return { provider: m[1] as GatewayId, ref: m[2] };
  if (/^cs_(test|live)_/.test(reference)) return { provider: "STRIPE", ref: reference };
  return null;
}

export const GATEWAY_NAME: Record<GatewayId, string> = { STRIPE: "Stripe (Apple Pay / Google Pay / card)", SKIPCASH: "SkipCash (NAPS / Visa / Mastercard)" };
