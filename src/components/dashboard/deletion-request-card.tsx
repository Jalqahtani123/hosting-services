"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { respondDeletionRequestAction } from "@/actions/account-deletion";
import { useAction } from "@/components/ui/use-action";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { DELETION_REQUEST_TITLE } from "@/lib/deletion-request";
import { formatMoney } from "@/lib/money";
import { TimeAgo } from "@/components/time-ago";

export type DeletionRequestView = { id: string; reason: string; createdAt: string; walletBalance: number; lifetimeSpend: number; activeServers: number };

/** Inbox notice on every dashboard page while the owner's deletion request waits for the customer's answer. */
export function DeletionRequestCard({ request, currency }: { request: DeletionRequestView; currency: string }) {
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const router = useRouter();
  const [gone, setGone] = useState(false);
  if (gone) return null;

  async function agree() {
    if (!(await confirm({ title: "Agree to delete your account?", body: "Your account, servers and files are permanently deleted. Payment history is kept anonymously. This cannot be undone.", confirmLabel: "Agree and delete" }))) return;
    const r = await run(() => respondDeletionRequestAction(request.id, "AGREE"), { refresh: false });
    if (r.ok && r.data?.deleted) window.location.assign("/signed-out");
  }
  async function decline() {
    const r = await run(() => respondDeletionRequestAction(request.id, "DECLINE"), { refresh: false });
    if (r.ok) {
      setGone(true);
      router.refresh();
    }
  }

  return (
    <section role="alert" aria-label="Account deletion request" className="mb-4 rounded-2xl border border-status-offline bg-bg-inset p-4" data-testid="deletion-request-card">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-status-offline" />
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="font-semibold text-text-primary">{DELETION_REQUEST_TITLE}</h2>
          <p className="text-sm text-text-primary">Reason: <span className="text-text-primary" data-testid="deletion-request-reason">{request.reason}</span></p>
          <p className="text-sm text-text-secondary">
            Remaining wallet balance <b className="tabular-nums text-text-primary">{formatMoney(request.walletBalance, currency)}</b> · lifetime value <b className="tabular-nums text-text-primary">{formatMoney(request.lifetimeSpend, currency)}</b> · {request.activeServers} active server{request.activeServers === 1 ? "" : "s"}
          </p>
          <p className="text-xs text-text-secondary">Sent <TimeAgo date={request.createdAt} />. Nothing is deleted unless you agree.</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <button className="btn-danger min-h-11" disabled={pending} data-testid="deletion-agree" onClick={() => void agree()}>Agree</button>
            <button className="btn-ghost min-h-11" disabled={pending} data-testid="deletion-decline" onClick={() => void decline()}>Decline</button>
          </div>
        </div>
      </div>
    </section>
  );
}
