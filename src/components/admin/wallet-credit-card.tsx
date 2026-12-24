"use client";

import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { adminCreditWalletAction, adminFindWalletUsersAction, type WalletUserHit } from "@/actions/admin/wallet-credit";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";

/** ADMIN only: credit or deduct any customer's wallet by email, no top-up request needed. A reason is required and audit-logged. */
export function WalletCreditCard({ currency, defaultEmail = "" }: { currency: string; defaultEmail?: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [email, setEmail] = useState(defaultEmail);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [direction, setDirection] = useState<"credit" | "debit">("credit");
  const [hits, setHits] = useState<WalletUserHit[]>([]);

  useEffect(() => {
    const q = email.trim();
    if (q.length < 2 || q.includes("@") && q.split("@")[1]?.includes(".")) return void setHits([]);
    const t = setTimeout(() => {
      void adminFindWalletUsersAction(q).then((r) => setHits(r.ok ? (r.data ?? []) : []));
    }, 250);
    return () => clearTimeout(t);
  }, [email]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const verb = direction === "credit" ? "Credit" : "Deduct";
    if (!(await confirm({ title: `${verb} ${amount} ${currency} ${direction === "credit" ? "to" : "from"} ${email.trim()}?`, body: "Free credit: applied immediately, customer limits do not apply, and it is written to the audit log with your reason.", confirmLabel: verb }))) return;
    const r = await run(() => adminCreditWalletAction({ email, amountMajor: amount, direction, note }), { refresh: true });
    if (r.ok) {
      setAmount("");
      setNote("");
    }
  }

  return (
    <section className="space-y-3" data-testid="wallet-credit" aria-labelledby="wallet-credit-title">
      <h2 id="wallet-credit-title" className="flex items-center gap-2 text-sm font-medium tracking-tight text-text-primary"><Wallet className="h-4 w-4 text-text-secondary" /> Add free credit</h2>
      <p className="text-xs text-text-secondary">Admins can credit any wallet, including their own, for free. Customer limits do not apply. Every change is logged.</p>
      <form onSubmit={(e) => void submit(e)} className="grid gap-3 sm:grid-cols-[2fr_1fr_auto]" data-testid="wallet-credit-form">
        <label className="block">
          <span className="label">Account email</span>
          <input className="input" type="text" list="wallet-credit-hits" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" data-testid="wallet-credit-email" />
          <datalist id="wallet-credit-hits">
            {hits.map((h) => <option key={h.email} value={h.email}>{h.name ?? ""}</option>)}
          </datalist>
        </label>
        <label className="block">
          <span className="label">Amount ({currency})</span>
          <input className="input num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="wallet-credit-amount" />
        </label>
        <div className="flex items-end">
          <div className="inline-flex rounded-xl border border-border-subtle bg-bg-inset p-1" role="group" aria-label="Direction">
            {(["credit", "debit"] as const).map((d) => (
              <button key={d} type="button" aria-pressed={direction === d} onClick={() => setDirection(d)} data-testid={`wallet-credit-${d}`} className={direction === d ? "min-h-10 coarse:min-h-11 rounded-lg bg-bg-elevated px-3 text-sm font-medium text-text-primary" : "min-h-10 coarse:min-h-11 rounded-lg px-3 text-sm text-text-secondary hover:text-text-primary"}>
                {d === "credit" ? "Credit" : "Deduct"}
              </button>
            ))}
          </div>
        </div>
        <label className="block sm:col-span-2">
          <span className="label">Reason (required)</span>
          <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Goodwill credit for ticket #104" data-testid="wallet-credit-note" />
        </label>
        <div className="flex items-end">
          <button className="btn-primary min-h-11 w-full sm:w-auto" disabled={pending || !email.trim() || !amount.trim() || !note.trim()} data-testid="wallet-credit-submit">
            {direction === "credit" ? "Add credit" : "Deduct credit"}
          </button>
        </div>
      </form>
    </section>
  );
}
