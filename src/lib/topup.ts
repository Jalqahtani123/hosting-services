import "server-only";
import type { SiteSettings, User } from "@prisma/client";
import { effectiveLimits } from "./limits";
import { formatMoney } from "./money";
import { stripeConfigured } from "./stripe";

/** One place for top-up rules: minimum, per-request cap (max order amount) and the wallet balance cap. */
export function validateTopUpAmount(user: Pick<User, "walletBalance" | "maxOrderAmount" | "maxWalletCap">, settings: SiteSettings, amount: number): string | null {
  if (!Number.isInteger(amount) || amount <= 0) return "Enter the amount you want to add";
  if (amount < settings.minTopUp) return `Minimum top-up is ${formatMoney(settings.minTopUp, settings.currency)}`;
  const { maxOrderAmount, maxWalletCap } = effectiveLimits(user, settings);
  if (maxOrderAmount !== null && amount > maxOrderAmount) return `A single top-up can be at most ${formatMoney(maxOrderAmount, settings.currency)}`;
  if (maxWalletCap !== null && user.walletBalance + amount > maxWalletCap) {
    return `Your wallet can hold at most ${formatMoney(maxWalletCap, settings.currency)}. You can add up to ${formatMoney(Math.max(0, maxWalletCap - user.walletBalance), settings.currency)} right now.`;
  }
  return null;
}

/** Props for the Add Funds modal (caps are the customer's effective limits). */
export function topUpConfig(user: Pick<User, "walletBalance" | "maxOrderAmount" | "maxWalletCap">, settings: SiteSettings) {
  const limits = effectiveLimits(user, settings);
  return {
    instructions: settings.topUpInstructions,
    currency: settings.currency,
    minTopUp: settings.minTopUp,
    stripeEnabled: stripeConfigured(),
    maxWalletCap: limits.maxWalletCap,
    maxOrderAmount: limits.maxOrderAmount,
    balance: user.walletBalance,
  };
}
