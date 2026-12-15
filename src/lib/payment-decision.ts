/**
 * Pure decision logic shared by every payment webhook (Stripe, SkipCash). Given the stored Payment row and the
 * facts reported by the (already signature-verified) provider, decide what to do. The caller then performs the
 * PENDING -> PAID claim inside a DB transaction, which is the actual race-free lock.
 */

export type StoredPayment = { provider: string; status: string; amount: number; currency: string };
export type ProviderReport = { provider: string; paid: boolean; amount: number | null; currency: string | null };

export type PaymentDecision =
  | { action: "credit" }
  /** Already credited (provider retried the webhook) — do nothing */
  | { action: "duplicate" }
  /** Not actionable (unknown reference, not paid yet, row already FAILED, wrong provider) — do nothing */
  | { action: "ignore"; reason: "unknown-payment" | "not-paid" | "not-pending" | "provider-mismatch" }
  /** Provider reported different money than we stored — mark the payment FAILED, never credit */
  | { action: "fail"; reason: "amount-mismatch" | "currency-mismatch" | "currency-not-qar" };

export function decidePaymentCredit(payment: StoredPayment | null, report: ProviderReport): PaymentDecision {
  if (!payment) return { action: "ignore", reason: "unknown-payment" };
  if (payment.provider !== report.provider) return { action: "ignore", reason: "provider-mismatch" };
  if (!report.paid) return { action: "ignore", reason: "not-paid" };
  if (payment.status === "PAID") return { action: "duplicate" };
  if (payment.status !== "PENDING") return { action: "ignore", reason: "not-pending" };
  if (payment.currency.toUpperCase() !== "QAR") return { action: "fail", reason: "currency-not-qar" };
  if (report.currency !== null && report.currency.toUpperCase() !== payment.currency.toUpperCase()) return { action: "fail", reason: "currency-mismatch" };
  if (report.amount === null || report.amount !== payment.amount) return { action: "fail", reason: "amount-mismatch" };
  return { action: "credit" };
}
