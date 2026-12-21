"use client";

import { Modal } from "@/components/ui/primitives";
import { BankTopupCard } from "@/components/wallet/bank-topup-card";
import { PolicyNotice } from "@/components/policy-page";
import type { GatewayId } from "@/lib/gateways";

/** True liquid glass for the Add funds modal: translucent backdrop and panel, no opaque wall. Merged after the shared Modal defaults. */
export const TOPUP_MODAL_BACKDROP_CLASS = "bg-black/45 backdrop-blur-md";
export const TOPUP_MODAL_PANEL_CLASS = "bg-[#0f0b1a]/75 backdrop-blur-xl border border-white/12";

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
}: {
  open: boolean;
  onClose: () => void;
  config: TopUpConfig;
  suggested?: number;
  /** Pre-fills the amount (whole QAR, e.g. the exact amount missing at checkout) every time the modal opens */
  initialAmount?: number;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Add funds to your wallet" wide backdropClassName={TOPUP_MODAL_BACKDROP_CLASS} panelClassName={TOPUP_MODAL_PANEL_CLASS}>
      <div className="space-y-5" data-testid="topup-modal">
        <BankTopupCard
          embedded
          currency={config.currency}
          minTopUp={config.minTopUp}
          recent={[]}
          presets={TOPUP_PRESETS}
          initialAmount={initialAmount}
        />
        <PolicyNotice className="text-center text-xs text-zinc-500" />
      </div>
    </Modal>
  );
}
