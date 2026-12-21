"use client";

import { useState } from "react";
import { Loader2, PlusCircle } from "lucide-react";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Field } from "@/components/ui/primitives";
import { creditUncreditedPaymentAction, logManualTopupAction } from "@/actions/admin/topups";

/** One-click credit for a payment the gateway confirmed but the wallet never received. The server action is idempotent. */
export function CreditButton({ paymentId, label, email }: { paymentId: string; label: string; email: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  return (
    <button
      className="btn-primary btn-sm whitespace-nowrap"
      disabled={pending}
      data-testid="topup-credit"
      onClick={async () => {
        if (await confirm({ title: `Credit ${label} to wallet?`, body: `Only credit after checking the gateway dashboard. This adds ${label} to ${email} exactly once.`, confirmLabel: "Credit wallet", danger: false })) {
          await run(() => creditUncreditedPaymentAction(paymentId));
        }
      }}
    >
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlusCircle className="h-3.5 w-3.5" />} Credit {label} to Wallet
    </button>
  );
}

/** "Log Verified Manual Top-Up": only the last 4 card digits are accepted, never a full card number. */
export function ManualTopupForm() {
  const { run, pending } = useAction();
  const [email, setEmail] = useState("");
  const [amount, setAmount] = useState("");
  const [last4, setLast4] = useState("");
  const [reference, setReference] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const r = await run(() => logManualTopupAction({ userEmail: email, amountMajor: Number(amount), cardLast4: last4, reference }));
    if (r.ok) {
      setEmail("");
      setAmount("");
      setLast4("");
      setReference("");
    }
  }
  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="manual-topup-form">
      <Field label="Customer email"><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" /></Field>
      <Field label="Amount (QAR)"><input className="input" type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" /></Field>
      <Field label="Card last 4" hint="Last 4 digits only"><input className="input" required pattern="\d{4}" maxLength={4} inputMode="numeric" autoComplete="off" value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))} /></Field>
      <Field label="Reference note" hint="Unique, e.g. receipt no."><input className="input" required minLength={4} maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
      <div className="flex items-end"><button className="btn-primary w-full" disabled={pending}>{pending && <Loader2 className="h-4 w-4 animate-spin" />} Log &amp; credit</button></div>
    </form>
  );
}
