"use client";

import { useEffect, useState } from "react";
import { CreditCard, Loader2, ShieldCheck, Smartphone } from "lucide-react";
import { Modal } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { GATEWAY_INFO, MIN_ONLINE_PAYMENT, NO_GATEWAY_NOTICE, type GatewayId } from "@/lib/gateways";
import { formatMoney, toMajor, toMinor } from "@/lib/money";
import { cn } from "@/lib/utils";
import { SandboxBadge } from "@/components/sandbox-badge";
import { PolicyNotice } from "@/components/policy-page";

const PRESETS = [10, 25, 50, 100, 250];

const ENDPOINT: Record<GatewayId, string> = {
  STRIPE: "/api/payments/stripe/checkout",
  SKIPCASH: "/api/payments/skipcash/checkout",
};

export type TopUpConfig = {
  currency: string;
  minTopUp: number;
  /** Gateways with API keys configured (server-computed by availableGateways) */
  gateways: GatewayId[];
  maxWalletCap: number | null;
  maxOrderAmount: number | null;
  balance?: number;
  /** Test keys or DEMO_MODE are active: no real money moves */
  sandbox?: boolean;
};

/** Shown instead of any payment buttons when no gateway has keys. */
export function GatewayNotice({ className }: { className?: string }) {
  return (
    <p role="status" data-testid="gateway-notice" className={cn("rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200", className)}>
      {NO_GATEWAY_NOTICE}
    </p>
  );
}

export function TopUpModal({
  open,
  onClose,
  config,
  suggested,
  initialAmount,
}: {
  open: boolean;
  onClose: () => void;
  config: TopUpConfig;
  suggested?: number;
  /** Pre-fills the amount (whole QAR, e.g. the exact amount missing at checkout) every time the modal opens */
  initialAmount?: number;
}) {
  const toast = useToast();
  const { currency } = config;
  const min = Math.max(config.minTopUp, MIN_ONLINE_PAYMENT);
  const start = Math.max(toMajor(min), suggested ? Math.ceil(toMajor(suggested)) : 50);
  const [amount, setAmount] = useState(String(initialAmount !== undefined && initialAmount > 0 ? initialAmount : start));
  useEffect(() => {
    if (open && initialAmount !== undefined && initialAmount > 0) setAmount(String(initialAmount));
  }, [open, initialAmount]);
  const [busy, setBusy] = useState<GatewayId | null>(null);

  const minor = toMinor(Number(amount) || 0);
  const room = config.maxWalletCap !== null && config.balance !== undefined ? Math.max(0, config.maxWalletCap - config.balance) : null;
  const problem =
    !minor ? "Enter an amount" :
    minor < min ? `Minimum is ${formatMoney(min, currency)}` :
    config.maxOrderAmount !== null && minor > config.maxOrderAmount ? `Maximum per top-up is ${formatMoney(config.maxOrderAmount, currency)}` :
    room !== null && minor > room ? `Your wallet can take ${formatMoney(room, currency)} more` : null;

  async function pay(gateway: GatewayId) {
    setBusy(gateway);
    const res = await fetch(ENDPOINT[gateway], { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: Number(amount) }) });
    const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !json.url) {
      setBusy(null);
      return toast("error", json.error ?? "Could not start checkout");
    }
    window.location.href = json.url;
  }

  return (
    <Modal open={open} onClose={onClose} title="Add funds to your wallet" wide>
      <div className="space-y-5" data-testid="topup-modal">
        {config.sandbox && <SandboxBadge />}
        {config.gateways.length === 0 ? (
          <GatewayNotice />
        ) : (
          <>
            <div>
              <span className="label">Amount ({currency})</span>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((p) => (
                  <button key={p} type="button" onClick={() => setAmount(String(p))} className={cn("rounded-xl border px-4 py-2 text-sm font-bold tabular-nums transition", Number(amount) === p ? "border-brand bg-brand/15 text-brand" : "border-white/10 text-zinc-200 hover:border-white/30")}>
                    {p} {currency}
                  </button>
                ))}
                <input className="input w-36 tabular-nums" type="number" min={toMajor(min)} step="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Custom amount" data-testid="topup-amount" />
              </div>
              <p className={cn("mt-1.5 text-xs", problem ? "text-amber-300" : "text-zinc-500")}>
                {problem ?? `You'll add ${formatMoney(minor, currency)}${config.balance !== undefined ? ` · new balance ${formatMoney(config.balance + minor, currency)}` : ""}`}
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {config.gateways.map((g) => {
                const info = GATEWAY_INFO[g];
                const Icon = g === "STRIPE" ? Smartphone : CreditCard;
                return (
                  <div key={g} className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 p-4" data-testid={`gateway-${g.toLowerCase()}`}>
                    <div>
                      <div className="flex items-center gap-2 font-semibold text-white"><Icon className="h-4 w-4 text-brand" />{info.label}</div>
                      <p className="mt-1 text-xs text-zinc-400">{info.blurb}</p>
                    </div>
                    <button className="btn-primary w-full" disabled={busy !== null || !!problem} onClick={() => pay(g)} data-testid={`pay-${g.toLowerCase()}`}>
                      {busy === g ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} Pay {formatMoney(minor, currency)}
                    </button>
                  </div>
                );
              })}
            </div>
            <PolicyNotice className="text-center text-xs text-zinc-500" />
            <p className="text-center text-xs text-zinc-500">Your wallet is credited automatically as soon as the payment is confirmed. Card details are entered on the payment provider&apos;s page, never on this site.</p>
          </>
        )}
      </div>
    </Modal>
  );
}
