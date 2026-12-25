import "server-only";
import type { SiteSettings, User } from "@prisma/client";
import { effectiveLimits } from "./limits";
import { formatMoney } from "./money";
import { isDemoActive } from "./sandbox-mode";
import { availableGateways, onlineAmountError } from "./gateways";

/** One place for top-up rules: minimum (never under 10 QAR), per-request cap (max order amount) and the wallet balance cap. */
export function validateTopUpAmount(user: Pick<User, "walletBalance" | "maxOrderAmount" | "maxWalletCap">, settings: SiteSettings, amount: number): string | null {
  const { maxOrderAmount, maxWalletCap } = effectiveLimits(user, settings);
  return onlineAmountError(amount, { min: settings.minTopUp, maxOrder: maxOrderAmount, maxWalletCap, balance: user.walletBalance, currency: settings.currency, format: formatMoney });
}

/** Props for the Add funds modal (caps are the customer's effective limits). */
export function topUpConfig(user: Pick<User, "walletBalance" | "maxOrderAmount" | "maxWalletCap">, settings: SiteSettings) {
  const limits = effectiveLimits(user, settings);
  return {
    currency: settings.currency,
    minTopUp: settings.minTopUp,
    gateways: availableGateways(process.env),
    sandbox: isDemoActive(process.env, settings.demoDisabled),
    maxWalletCap: limits.maxWalletCap,
    maxOrderAmount: limits.maxOrderAmount,
    balance: user.walletBalance,
  };
}
