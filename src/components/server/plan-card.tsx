import { Boxes } from "lucide-react";
import { planLines, type PlanSummaryInput } from "@/lib/plan-summary";

/** "Your plan": every allowance in plain words, so a customer never has to guess what they are paying for. */
export function PlanCard({ server, backupsUsed }: { server: PlanSummaryInput; backupsUsed: number }) {
  return (
    <div className="card card-pad space-y-3" data-testid="plan-card">
      <h3 className="flex items-center gap-2 text-lg font-bold text-white"><Boxes className="h-5 w-5 text-brand" /> Your plan</h3>
      <p className="text-sm text-zinc-400">Everything this server includes. Live usage is in the strip at the top of the page.</p>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {planLines(server, backupsUsed).map((l) => (
          <div key={l.key} className="min-w-0 rounded-xl bg-white/5 p-3" title={l.hint} data-testid={`plan-${l.key}`}>
            <dt className="text-xs text-zinc-400">{l.label}</dt>
            <dd className="truncate text-base font-bold text-white">{l.value}</dd>
            <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-zinc-500">{l.hint}</p>
          </div>
        ))}
      </dl>
    </div>
  );
}
