"use client";

import { Modal } from "@/components/ui/primitives";
import { BankTopupCard } from "@/components/wallet/bank-topup-card";
import { PolicyNotice } from "@/components/policy-page";
import type { GatewayId } from "@/lib/gateways";
import { translate, type Lang } from "@/lib/i18n-dict";

/** True liquid glass for the Add funds modal: translucent backdrop and panel, no opaque wall. Merged after the shared Modal defaults. */
export const TOPUP_MODAL_BACKDROP_CLASS = "topup-glass-backdrop bg-[radial-gradient(60%_50%_at_50%_0%,rgba(124,58,237,0.16),transparent_70%)] bg-black/45 backdrop-blur-md";
export const TOPUP_MODAL_PANEL_CLASS =
  "topup-glass-panel bg-[#0f0b1a]/50 bg-[linear-gradient(145deg,rgba(139,92,246,0.16),rgba(15,11,26,0.78)_55%)] backdrop-blur-xl border border-violet-300/20 shadow-[inset_0_1px_0_rgba(221,214,254,0.28),0_24px_64px_rgba(46,16,101,0.5)]";

export const TOPUP_PRESETS = [10, 25, 50, 100, 250];

export type TopUpConfig = {
  currency: string;
  minTopUp: number;
  /** Gateways with API keys configured. Kept for callers; the modal no longer offers online checkout. */
  gateways: GatewayId[];
  maxWalletCap: number | null;
  maxOrderAmount: number | null;
  balance?: number;
  /** Test keys or DEMO_MODE are active: no real money moves */
  sandbox?: boolean;
};

/**
 * "Add funds" modal. Customers top up by bank transfer or a Discord ticket only; there is no online
 * (Stripe / SkipCash) checkout and no sandbox banner here.
 */
export function TopUpModal({
  open,
  onClose,
  config,
  initialAmount,
  storefront,
  lang = "en",
}: {
  open: boolean;
  onClose: () => void;
  config: TopUpConfig;
  suggested?: number;
  /** Pre-fills the amount (whole QAR, e.g. the exact amount missing at checkout) every time the modal opens */
  initialAmount?: number;
  /** Public order pages only: scopes the portaled modal to the storefront indigo accent. The dashboard wallet leaves it off. */
  storefront?: boolean;
  /** Storefront language: titles the modal, flips it to RTL and translates the policy line. Defaults to English. */
  lang?: Lang;
}) {
  return (
    <Modal open={open} onClose={onClose} title={translate(lang, "topup.title")} closeLabel={translate(lang, "common.close")} dir={lang === "ar" ? "rtl" : undefined} lang={lang === "ar" ? "ar" : undefined} wide storefront={storefront} backdropClassName={TOPUP_MODAL_BACKDROP_CLASS} panelClassName={TOPUP_MODAL_PANEL_CLASS}>
      <div className="space-y-5" data-testid="topup-modal">
        <BankTopupCard
          embedded
          currency={config.currency}
          minTopUp={config.minTopUp}
          recent={[]}
          presets={TOPUP_PRESETS}
          initialAmount={initialAmount}
          balance={config.balance}
          maxWalletCap={config.maxWalletCap}
          lang={lang}
        />
        <PolicyNotice className="text-center text-xs text-zinc-400" lang={lang} />
      </div>
    </Modal>
  );
}
