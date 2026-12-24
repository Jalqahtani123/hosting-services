"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Send, ShieldAlert, Trash2, Undo2 } from "lucide-react";
import { Modal } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { cancelDeletionRequestAction, deletionPreflightAction, requestAccountDeletionAction, type DeletionPreflight } from "@/actions/account-deletion";
import { deleteUserPermanentlyAction } from "@/actions/admin/users";
import { DELETION_REASON_MAX, DELETION_REASON_MIN } from "@/lib/account-deletion";
import { formatMoney } from "@/lib/money";
import { TimeAgo } from "@/components/time-ago";

/**
 * Danger zone for one account. Empty accounts get a plain confirmation. Accounts with money, history or servers cannot be
 * deleted outright: the owner must give a reason and send the customer a request that only the customer can approve.
 */
export function AccountDeletionCard({ userId, email, currency, onDeleted }: { userId: string; email: string; currency: string; onDeleted: () => void }) {
  const { run, pending: busy } = useAction();
  const confirm = useConfirm();
  const [pre, setPre] = useState<DeletionPreflight | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    const r = await deletionPreflightAction(userId);
    if (r.ok && r.data) setPre(r.data);
    else if (!r.ok) setError(r.error);
  }, [userId]);
  useEffect(() => {
    void load();
  }, [load]);

  const trimmed = reason.replace(/\s+/g, " ").trim();
  const reasonOk = trimmed.length >= DELETION_REASON_MIN && trimmed.length <= DELETION_REASON_MAX;

  async function deleteEmpty() {
    if (!(await confirm({ title: "Are you sure you want to delete this account?", body: `${email} has no wallet balance, no spending history and no active servers. This cannot be undone.`, confirmLabel: "Delete account" }))) return;
    const r = await run(() => deleteUserPermanentlyAction(userId, ""), { refresh: true });
    if (r.ok) onDeleted();
    else await load();
  }

  async function sendRequest() {
    const r = await run(() => requestAccountDeletionAction(userId, reason), { refresh: false });
    if (r.ok) {
      setOpen(false);
      setReason("");
    }
    await load();
  }

  async function cancel(id: string) {
    await run(() => cancelDeletionRequestAction(id), { refresh: false });
    await load();
  }

  return (
    <div className="space-y-2 rounded-xl border border-status-offline/30 p-3" data-testid="delete-account-card">
      <div className="text-sm font-semibold text-text-primary">Danger zone</div>
      {error && <p className="text-xs text-status-offline">{error}</p>}
      {!pre && !error && <Loader2 className="h-4 w-4 animate-spin text-text-secondary" />}

      {pre?.pending ? (
        <div className="space-y-2 rounded-lg border border-status-pending/30 bg-status-pending/15 p-3 text-sm" data-testid="deletion-pending">
          <div className="flex items-center gap-2 font-semibold text-status-pending"><ShieldAlert className="h-4 w-4" /> Waiting for the customer&apos;s answer</div>
          <p className="text-text-secondary">Reason sent: <span className="text-text-primary">{pre.pending.reason}</span></p>
          <p className="text-xs text-text-secondary">
            Sent <TimeAgo date={pre.pending.createdAt} />. Wallet {formatMoney(pre.pending.walletBalance, currency)} · lifetime value {formatMoney(pre.pending.lifetimeSpend, currency)} · {pre.pending.activeServers} active server{pre.pending.activeServers === 1 ? "" : "s"}.
            The account is only deleted if the customer clicks Agree.
          </p>
          <button className="btn-ghost btn-sm" disabled={busy} data-testid="deletion-cancel" onClick={() => void cancel(pre.pending!.id)}><Undo2 className="h-3.5 w-3.5" /> Cancel request</button>
        </div>
      ) : pre?.protected ? (
        <>
          <p className="text-xs text-text-secondary">
            This account has {pre.reasons.join(", ")}. It cannot be deleted without the customer&apos;s consent.
          </p>
          <button className="btn-danger w-full" disabled={busy} data-testid="delete-account" onClick={() => setOpen(true)}><Trash2 className="h-4 w-4" /> Request account deletion</button>
        </>
      ) : pre ? (
        <button className="btn-danger w-full" disabled={busy} data-testid="delete-account" onClick={() => void deleteEmpty()}><Trash2 className="h-4 w-4" /> Delete account</button>
      ) : null}

      <Modal open={open} onClose={() => setOpen(false)} title="Request account deletion">
        {pre && (
          <div className="space-y-4" data-testid="deletion-request-modal">
            <div className="rounded-xl border border-status-offline/30 bg-status-offline/15 p-3 text-sm text-status-offline" role="alert">
              <div className="mb-1 font-semibold">This account still holds value</div>
              <ul className="list-disc space-y-0.5 ps-5 text-status-offline">
                <li>Wallet balance: <b className="tabular-nums" data-testid="deletion-wallet">{formatMoney(pre.facts.walletBalance, currency)}</b></li>
                <li>Lifetime value: <b className="tabular-nums" data-testid="deletion-ltv">{formatMoney(pre.facts.lifetimeSpend, currency)}</b>{pre.facts.paidPayments > 0 ? ` (${pre.facts.paidPayments} payment${pre.facts.paidPayments === 1 ? "" : "s"})` : ""}</li>
                <li>Active servers: <b className="tabular-nums" data-testid="deletion-servers">{pre.facts.activeServers}</b></li>
              </ul>
              <p className="mt-2 text-xs text-status-offline">Nothing is deleted now. {email} gets an inbox notice with your reason and the numbers above, and the account is only deleted if they click Agree.</p>
            </div>
            <label className="block">
              <span className="label">Reason (required, shown to the customer)</span>
              <textarea className="input min-h-24" value={reason} maxLength={DELETION_REASON_MAX} onChange={(e) => setReason(e.target.value)} placeholder="Why should this account be deleted?" data-testid="deletion-reason" aria-required="true" />
              <span className="mt-1 block text-xs text-text-secondary">At least {DELETION_REASON_MIN} characters.</span>
            </label>
            <div className="flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn-danger" disabled={!reasonOk || busy} data-testid="deletion-send" onClick={() => void sendRequest()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send deletion request
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
