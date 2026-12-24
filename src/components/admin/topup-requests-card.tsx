"use client";

import { useState } from "react";
import { Check, Landmark, X } from "lucide-react";
import { approveTopupRequestAction, rejectTopupRequestAction } from "@/actions/topup-requests";
import { useAction } from "@/components/ui/use-action";
import { useConfirm, usePrompt } from "@/components/ui/confirm-dialog";
import { EmptyState } from "@/components/ui/primitives";
import { TimeAgo } from "@/components/time-ago";
import { amountLabel, TOPUP_METHOD_LABEL, type TopupMethodKey } from "@/lib/topup-request";
import { formatMoney } from "@/lib/money";

export type PendingTopup = { id: string; code: string; name: string | null; email: string; amount: number | null; method: TopupMethodKey; createdAt: string };

/** Pending manual top-ups for the owner: Approve credits the wallet once, Reject leaves it untouched. */
export function TopupRequestsCard({ requests, currency }: { requests: PendingTopup[]; currency: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [amounts, setAmounts] = useState<Record<string, string>>({});

  async function approve(r: PendingTopup) {
    const typed = amounts[r.id]?.trim();
    const minor = r.amount ?? (typed ? Math.round(Number(typed) * 100) : NaN);
    if (!Number.isFinite(minor) || minor <= 0) {
      await run(async () => ({ ok: false as const, error: "Enter the amount to credit first" }), { refresh: false });
      return;
    }
    if (!(await confirm({ title: `Credit ${formatMoney(minor, currency)} to ${r.email}?`, body: `Order ${r.code}. Only approve after you have seen the payment. The wallet is credited immediately.`, confirmLabel: "Approve and credit" }))) return;
    await run(() => approveTopupRequestAction(r.id, r.amount === null ? Number(typed) : undefined), { refresh: true });
  }

  async function reject(r: PendingTopup) {
    const reason = await prompt({ title: `Reject ${r.code}?`, body: "The wallet is not changed. The customer is told it was declined.", label: "Reason (optional, shown to the customer)", optional: true, confirmLabel: "Reject request", maxLength: 300 });
    if (reason === null) return;
    await run(() => rejectTopupRequestAction(r.id, reason), { refresh: true });
  }

  return (
    <section className="glass-panel card-pad mb-4 space-y-3" data-testid="topup-requests" aria-labelledby="topup-requests-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="topup-requests-title" className="flex items-center gap-2 font-semibold text-text-primary"><Landmark className="h-4 w-4 text-accent-primary" /> Pending top-up requests</h2>
        <span className="badge border border-border-subtle bg-bg-elevated text-text-secondary" data-testid="topup-pending-count">{requests.length}</span>
      </div>
      {requests.length === 0 ? (
        <EmptyState testId="topup-empty" icon={<Landmark className="h-6 w-6" />} title="No pending top-ups">Website-ticket and Discord-ticket requests from customers show up here for approval.</EmptyState>
      ) : (
        <ul className="divide-y divide-border-subtle" data-testid="topup-list">
          {requests.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3" data-testid="topup-row" data-code={r.code}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="num font-semibold text-text-primary">{r.code}</span>
                  <span className="badge border border-status-pending/30 bg-status-pending/15 text-status-pending">Pending</span>
                  <span className="text-xs text-text-secondary">{TOPUP_METHOD_LABEL[r.method]} · <TimeAgo date={r.createdAt} /></span>
                </div>
                <div className="truncate text-sm text-text-secondary">{r.name ? `${r.name} · ` : ""}{r.email}</div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {r.amount === null ? (
                  <input className="input num !w-28 !py-1.5" inputMode="decimal" placeholder={`Amount (${currency})`} aria-label={`Amount to credit for ${r.code}`} value={amounts[r.id] ?? ""} onChange={(e) => setAmounts({ ...amounts, [r.id]: e.target.value })} data-testid="topup-amount-override" />
                ) : (
                  <span className="num font-semibold text-text-primary">{amountLabel(r.amount, currency)}</span>
                )}
                <button className="btn-primary btn-sm min-h-10" disabled={pending} onClick={() => void approve(r)} data-testid="topup-approve"><Check className="h-3.5 w-3.5" /> Approve</button>
                <button className="btn-ghost btn-sm min-h-10" disabled={pending} onClick={() => void reject(r)} data-testid="topup-reject"><X className="h-3.5 w-3.5" /> Reject</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
