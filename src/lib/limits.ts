import "server-only";
import type { SiteSettings, User } from "@prisma/client";

/** Per-customer override wins over the global cap; null means unlimited. */
export function effectiveLimits(user: Pick<User, "maxOrderAmount" | "maxWalletCap">, settings: Pick<SiteSettings, "maxOrderAmount" | "maxWalletCap">) {
  return {
    maxOrderAmount: user.maxOrderAmount ?? settings.maxOrderAmount ?? null,
    maxWalletCap: user.maxWalletCap ?? settings.maxWalletCap ?? null,
  };
}
