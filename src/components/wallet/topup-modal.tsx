"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Wallet } from "lucide-react";
import { Modal, Field } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { SimpleMarkdown } from "@/components/markdown";
import { createTicket } from "@/actions/tickets";
import { formatMoney, toMajor } from "@/lib/money";

export function TopUpModal({
  open,
  onClose,
  instructions,
  currency,
  minTopUp,
  suggested,
}: {
  open: boolean;
  onClose: () => void;
  instructions: string;
  currency: string;
  minTopUp: number;
  suggested?: number;
}) {
  const router = useRouter();
  const { run, pending } = useAction();
  const [amount, setAmount] = useState(String(Math.max(toMajor(minTopUp), suggested ? Math.ceil(toMajor(suggested)) : 50)));
  const [message, setMessage] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Add Funds / Top Up">
      <div className="rounded-xl border border-brand/30 bg-brand/5 p-4 text-zinc-200">
        <div className="mb-2 flex items-center gap-2 font-semibold text-brand">
          <Wallet className="h-4 w-4" /> How to pay
        </div>
        <SimpleMarkdown text={instructions} />
      </div>
      <form
        className="mt-5 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const value = Number(amount);
          const res = await run(() =>
            createTicket({
              category: "TOPUP",
              subject: `Top-up request: ${formatMoney(Math.round(value * 100), currency)}`,
              body: message.trim() || `I would like to add ${formatMoney(Math.round(value * 100), currency)} to my wallet.`,
              topUpAmount: value,
            }),
          );
          if (res.ok && res.data) {
            onClose();
            router.push(`/dashboard/support?ticket=${res.data.id}`);
          }
        }}
      >
        <Field label={`Amount (${currency})`} hint={`Minimum ${formatMoney(minTopUp, currency)}`}>
          <input className="input" type="number" min={toMajor(minTopUp)} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
        </Field>
        <Field label="Payment details / message">
          <textarea className="input min-h-24" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="e.g. Sent via bank transfer, reference = my email" />
        </Field>
        <button className="btn-primary w-full" disabled={pending}>
          {pending ? "Opening ticket…" : "Open Top-Up Request Ticket"}
        </button>
        <p className="text-center text-xs text-zinc-500">No card payments are processed here — staff credit your wallet once payment is confirmed.</p>
      </form>
    </Modal>
  );
}
