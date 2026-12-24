/** What a customer must send when money left their account but the wallet did not update. One list, used everywhere. */
export const PAYMENT_PROOFS = [
  "Payment or transaction reference ID",
  "Exact amount paid (in QAR) and the date and time of payment",
  "Payment method used (bank transfer or Discord ticket)",
  "Screenshot of the bank deduction or the payment confirmation receipt (attach the image, or paste a link)",
  "Your DriftPVP account email address",
] as const;

export const MISSING_CREDIT_FAQ =
  "Wallet top-ups are confirmed by our team. Choose Add funds, then pay by bank transfer (with a website ticket) or through a Discord ticket, and your wallet is credited once we confirm your payment. " +
  "If you paid but your DriftPVP balance did not change, open a support ticket and send all five of these so we can check and credit you: " +
  PAYMENT_PROOFS.map((p, i) => `${i + 1}) ${p}`).join("; ") +
  ".";
