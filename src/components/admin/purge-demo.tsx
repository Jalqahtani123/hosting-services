"use client";

import { useState } from "react";
import { Eraser, Loader2, ShieldAlert } from "lucide-react";
import { Modal } from "@/components/ui/primitives";
import { useAction } from "@/components/ui/use-action";
import { getDemoDataReport, purgeDemoDataAction } from "@/actions/admin/ops";
import type { DemoDataReport } from "@/lib/purge";

const LABELS: [keyof DemoDataReport, string][] = [
  ["users", "Demo accounts"],
  ["servers", "Demo servers"],
  ["tickets", "Demo tickets"],
  ["transactions", "Demo ledger rows"],
  ["nodes", "Demo nodes"],
  ["promoCodes", "Demo promo codes"],
];

/** Danger-zone card: removes leftovers of the old demo seed. Real customers and the owner account are never touched. */
export function PurgeDemoCard() {
  const { run, pending } = useAction();
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<DemoDataReport | null>(null);
  const [text, setText] = useState("");
  const total = report ? Object.values(report).reduce((a, b) => a + b, 0) : 0;
  return (
    <section className="card card-pad border-status-offline/30" data-testid="purge-demo">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-text-primary"><ShieldAlert className="h-4 w-4 text-status-offline" /> Clean slate: purge demo / test data</h2>
          <p className="mt-1 max-w-2xl text-sm text-text-secondary">
            Removes accounts and servers left behind by older demo seeds (player@example.com, staff@example.com, “DriftPVP Practice”, “Lobby Proxy”…), with their tickets and ledger rows.
            Real customers, their servers, wallet deposits and your owner account are never touched.
          </p>
        </div>
        <button
          className="btn-ghost hover:!text-status-offline"
          onClick={async () => {
            setText("");
            setReport(null);
            setOpen(true);
            const r = await getDemoDataReport();
            if (r.ok && r.data) setReport(r.data);
          }}
        >
          <Eraser className="h-4 w-4" /> Review & purge…
        </button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Purge demo / test data">
        <div className="space-y-4">
          {!report ? (
            <p className="flex items-center gap-2 text-sm text-text-secondary"><Loader2 className="h-4 w-4 animate-spin" /> Checking…</p>
          ) : (
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {LABELS.map(([k, label]) => (
                <div key={k} className="flex justify-between rounded-lg bg-bg-elevated px-3 py-2">
                  <dt className="text-text-secondary">{label}</dt>
                  <dd className="font-semibold tabular-nums text-text-primary">{report[k]}</dd>
                </div>
              ))}
            </dl>
          )}
          {report && total === 0 ? (
            <p className="rounded-xl bg-bg-elevated px-3 py-2 text-sm text-text-primary">No demo data found, your database is already clean.</p>
          ) : (
            <form
              className="space-y-3"
              onSubmit={async (e) => {
                e.preventDefault();
                const r = await run(() => purgeDemoDataAction(text));
                if (r.ok) setOpen(false);
              }}
            >
              <label className="block">
                <span className="label">Type PURGE to confirm</span>
                <input className="input font-mono" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" aria-label="Confirmation text" placeholder="PURGE" />
              </label>
              <button className="btn-danger w-full" disabled={pending || text !== "PURGE" || !report}>
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eraser className="h-4 w-4" />} Permanently remove demo data
              </button>
            </form>
          )}
        </div>
      </Modal>
    </section>
  );
}
