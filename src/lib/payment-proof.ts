/** What a customer must send when money left their account but the wallet did not update. One list, used everywhere. */
export const PAYMENT_PROOFS = [
  "Payment or transaction reference ID",
  "Exact amount paid (in QAR) and the date and time of payment",
  "Payment method used (Apple Pay, Google Pay, NAPS, or Card)",
  "Screenshot of the bank deduction or the payment confirmation receipt (attach the image, or paste a link)",
  "Your DriftPVP account email address",
] as const;

export const MISSING_CREDIT_FAQ =
  "Wallet top-ups are online and automatic. Pay with Apple Pay, Google Pay, NAPS or Card and your balance updates within a few seconds. " +
  "If your bank or card was charged but your DriftPVP balance did not change, open a Support Ticket and send all five of these so we can check and credit you: " +
  PAYMENT_PROOFS.map((p, i) => `${i + 1}) ${p}`).join("; ") +
  ".";
