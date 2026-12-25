"use client";

import { useState } from "react";
import { Send, X } from "lucide-react";
import { removeSavedRecipientAction, transferWalletAction } from "@/actions/wallet-transfers";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatMoney } from "@/lib/money";
import type { SavedRecipient } from "@/lib/wallet-recipients";
import { useT } from "@/components/i18n-provider";

/** Send wallet balance to another account by email. Previous recipients are saved for one-click reuse. */
export function TransferCard({ currency, balance, recipients }: { currency: string; balance: number; recipients: SavedRecipient[] }) {
  const { t } = useT();
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const [email, setEmail] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const q = email.trim().toLowerCase();
  const matches = recipients.filter((r) => !q || r.email.toLowerCase().includes(q) || (r.name ?? "").toLowerCase().includes(q)).slice(0, 6);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(await confirm({ title: t("wallet.tr.confirmTitle", { amount, currency, email: email.trim() }), body: t("wallet.tr.confirmBody"), confirmLabel: t("wallet.tr.send") }))) return;
    const r = await run(() => transferWalletAction({ email, amountMajor: amount, note }), { refresh: true });
    if (r.ok) {
      setAmount("");
      setNote("");
    }
  }

  return (
    <section className="space-y-3 border-t border-border-subtle pt-4" data-testid="wallet-transfer" aria-labelledby="wallet-transfer-title">
      <div>
        <h2 id="wallet-transfer-title" className="flex items-center gap-2 text-sm font-medium tracking-tight text-text-primary"><Send className="h-4 w-4 text-text-secondary" /> {t("wallet.tr.title")}</h2>
        <p className="mt-1 text-xs text-text-secondary">{t("wallet.tr.available")} <bdi dir="ltr" className="num">{formatMoney(balance, currency)}</bdi>. {t("wallet.tr.needsAccount")}</p>
      </div>
      {recipients.length > 0 && (
        <div className="space-y-1.5" data-testid="transfer-recipients">
          <div className="eyebrow">{t("wallet.tr.saved")}</div>
          <ul className="flex flex-wrap gap-2">
            {matches.map((r) => (
              <li key={r.id} className="inline-flex items-center rounded-xl border border-border-subtle bg-bg-inset text-sm">
                <button type="button" className="min-h-9 px-3 text-text-primary hover:text-text-primary" onClick={() => setEmail(r.email)} data-testid="transfer-recipient">
                  {r.name ? <>{r.name} <span className="text-text-secondary">· {r.email}</span></> : r.email}
                </button>
                <button type="button" aria-label={t("wallet.tr.remove", { email: r.email })} className="min-h-9 px-2 text-text-secondary hover:text-text-primary" onClick={() => void run(() => removeSavedRecipientAction(r.id), { refresh: true })} data-testid="transfer-recipient-remove">
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="text-xs text-text-secondary">{t("wallet.tr.noMatch")}</li>}
          </ul>
        </div>
      )}
      <form onSubmit={(e) => void submit(e)} className="grid gap-3 sm:grid-cols-[2fr_1fr]" data-testid="transfer-form">
        <label className="block">
          <span className="label">{t("wallet.tr.email")}</span>
          <input className="input" dir="ltr" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="friend@example.com" data-testid="transfer-email" />
        </label>
        <label className="block">
          <span className="label">{t("wallet.tr.amount")} ({currency})</span>
          <input className="input num" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="transfer-amount" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">{t("wallet.tr.note")}</span>
          <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} data-testid="transfer-note" />
        </label>
        <div className="sm:col-span-2">
          <button className="btn-primary min-h-11 w-full sm:w-auto" disabled={pending || !email.trim() || !amount.trim()} data-testid="transfer-submit">{t("wallet.tr.send")}</button>
        </div>
      </form>
    </section>
  );
}
