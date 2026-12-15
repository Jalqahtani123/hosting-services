"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, CreditCard, ImagePlus, Loader2, Smartphone, Wallet, X } from "lucide-react";
import { Modal, Tabs } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/toast";
import { SimpleMarkdown } from "@/components/markdown";
import { formatMoney, toMajor, toMinor } from "@/lib/money";
import { cn } from "@/lib/utils";

const PRESETS = [10, 25, 50, 100, 250];
const METHODS = ["Fawran", "QIB transfer", "Bank transfer", "Discord / cash"];

export type TopUpConfig = {
  instructions: string;
  currency: string;
  minTopUp: number;
  stripeEnabled: boolean;
  maxWalletCap: number | null;
  maxOrderAmount: number | null;
  balance?: number;
};

export function TopUpModal({
  open,
  onClose,
  config,
  suggested,
  initialAmount,
  stayOnPage,
}: {
  open: boolean;
  onClose: () => void;
  config: TopUpConfig;
  suggested?: number;
  /** Pre-fills the amount (whole QAR, e.g. the exact amount missing at checkout) every time the modal opens */
  initialAmount?: number;
  /** After sending a transfer request, stay on the current page (e.g. checkout) instead of opening the ticket */
  stayOnPage?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const { currency } = config;
  const start = Math.max(toMajor(config.minTopUp), suggested ? Math.ceil(toMajor(suggested)) : 50);
  const [amount, setAmount] = useState(String(initialAmount !== undefined && initialAmount > 0 ? initialAmount : start));
  useEffect(() => {
    if (open && initialAmount !== undefined && initialAmount > 0) setAmount(String(initialAmount));
  }, [open, initialAmount]);
  const [tab, setTab] = useState<"transfer" | "card">("transfer");
  const [method, setMethod] = useState(METHODS[0]);
  const [note, setNote] = useState("");
  const [receipt, setReceipt] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const minor = toMinor(Number(amount) || 0);
  const room = config.maxWalletCap !== null && config.balance !== undefined ? Math.max(0, config.maxWalletCap - config.balance) : null;
  const problem =
    !minor ? "Enter an amount" :
    minor < config.minTopUp ? `Minimum is ${formatMoney(config.minTopUp, currency)}` :
    config.maxOrderAmount !== null && minor > config.maxOrderAmount ? `Maximum per top-up is ${formatMoney(config.maxOrderAmount, currency)}` :
    room !== null && minor > room ? `Your wallet can take ${formatMoney(room, currency)} more` : null;

  function pick(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast("error", "Receipts must be PNG, JPG or WebP images");
    if (file.size > 5 * 1024 * 1024) return toast("error", "Receipt images can be at most 5 MB");
    setReceipt(file);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return URL.createObjectURL(file);
    });
  }

  async function submitTransfer() {
    setBusy(true);
    const form = new FormData();
    form.append("amount", amount);
    form.append("method", method);
    form.append("note", note);
    if (receipt) form.append("receipt", receipt);
    const res = await fetch("/api/wallet/topup", { method: "POST", body: form });
    const json = (await res.json().catch(() => ({}))) as { ticketId?: number; error?: string };
    setBusy(false);
    if (!res.ok) return toast("error", json.error ?? "Could not send your request");
    toast("success", `Top-up request #${json.ticketId} sent — we'll credit your wallet once it's confirmed`);
    onClose();
    if (stayOnPage) router.refresh();
    else router.push(`/dashboard/support?ticket=${json.ticketId}`);
  }

  async function payInstantly() {
    setBusy(true);
    const res = await fetch("/api/payments/stripe/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: Number(amount) }) });
    const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !json.url) {
      setBusy(false);
      return toast("error", json.error ?? "Could not start checkout");
    }
    window.location.href = json.url;
  }

  return (
    <Modal open={open} onClose={onClose} title="Add funds to your wallet" wide>
      <div className="space-y-5">
        <div>
          <span className="label">Amount ({currency})</span>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p} type="button" onClick={() => setAmount(String(p))} className={cn("rounded-xl border px-4 py-2 text-sm font-bold tabular-nums transition", Number(amount) === p ? "border-brand bg-brand/15 text-brand" : "border-white/10 text-zinc-200 hover:border-white/30")}>
                {p} {currency}
              </button>
            ))}
            <input className="input w-36 tabular-nums" type="number" min={toMajor(config.minTopUp)} step="0.5" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Custom amount" />
          </div>
          <p className={cn("mt-1.5 text-xs", problem ? "text-amber-300" : "text-zinc-500")}>
            {problem ?? `You'll add ${formatMoney(minor, currency)}${config.balance !== undefined ? ` · new balance ${formatMoney(config.balance + minor, currency)}` : ""}`}
          </p>
        </div>

        <Tabs
          tabs={[
            { id: "transfer", label: <span className="inline-flex items-center gap-1.5"><Building2 className="h-4 w-4" />Fawran / QIB / transfer</span> },
            { id: "card", label: <span className="inline-flex items-center gap-1.5"><Smartphone className="h-4 w-4" />Apple Pay / Google Pay / card</span> },
          ]}
          value={tab}
          onChange={setTab}
        />

        {tab === "transfer" ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-brand/30 bg-brand/5 p-4 text-zinc-200">
              <div className="mb-2 flex items-center gap-2 font-semibold text-brand"><Wallet className="h-4 w-4" /> How to pay</div>
              <SimpleMarkdown text={config.instructions} copyable />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">I paid with</span>
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
                  {METHODS.map((m) => <option key={m}>{m}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="label">Reference / note (optional)</span>
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. transfer ref 4471" />
              </label>
            </div>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                pick(e.dataTransfer.files[0]);
              }}
              className={cn("flex items-center gap-4 rounded-xl border-2 border-dashed p-4 transition", drag ? "border-brand bg-brand/10" : "border-white/15")}
            >
              {preview ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={preview} alt="Receipt preview" className="h-20 w-20 rounded-lg object-cover" />
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="truncate text-white">{receipt?.name}</div>
                    <div className="text-xs text-zinc-500">Attached — staff will see it next to your request.</div>
                  </div>
                  <button type="button" className="rounded p-1 text-zinc-400 hover:text-white" onClick={() => { setReceipt(null); setPreview(null); }} aria-label="Remove receipt"><X className="h-4 w-4" /></button>
                </>
              ) : (
                <button type="button" onClick={() => input.current?.click()} className="flex w-full items-center gap-3 text-left text-sm text-zinc-300">
                  <ImagePlus className="h-8 w-8 text-zinc-500" />
                  <span><b className="text-white">Drop your payment screenshot here</b> or click to choose — PNG, JPG or WebP up to 5 MB. Receipts get approved fastest.</span>
                </button>
              )}
              <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} aria-label="Receipt image" />
            </div>
            <button className="btn-primary w-full" disabled={busy || !!problem} onClick={submitTransfer}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send top-up request ({formatMoney(minor, currency)})
            </button>
            <p className="text-center text-xs text-zinc-500">Staff confirm the transfer and credit your wallet — you&apos;ll get a notification.</p>
          </div>
        ) : config.stripeEnabled ? (
          <div className="space-y-3 text-center">
            <p className="text-sm text-zinc-300">Pay securely on Stripe&apos;s checkout page — Apple Pay and Google Pay appear automatically on supported devices. Your wallet is credited instantly.</p>
            <button className="btn-primary w-full py-3" disabled={busy || !!problem} onClick={payInstantly}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />} Pay {formatMoney(minor, currency)} instantly
            </button>
            <p className="text-xs text-zinc-500">Card details are entered on Stripe, never on this site.</p>
          </div>
        ) : (
          <div className="rounded-xl border border-white/10 bg-white/5 p-5 text-center" data-testid="stripe-fallback">
            <CreditCard className="mx-auto h-8 w-8 text-zinc-500" />
            <p className="mt-2 font-semibold text-white">Instant Apple Pay / Card checkout coming soon — use Fawran / QIB transfer tab.</p>
            <button className="btn-ghost btn-sm mt-3" onClick={() => setTab("transfer")}>Go to transfer tab</button>
          </div>
        )}
      </div>
    </Modal>
  );
}
