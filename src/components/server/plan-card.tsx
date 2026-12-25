"use client";

import { Boxes } from "lucide-react";
import { useT } from "@/components/i18n-provider";
import { planLines, type PlanSummaryInput } from "@/lib/plan-summary";

/** "Your plan": every allowance in plain words, so a customer never has to guess what they are paying for. */
export function PlanCard({ server, backupsUsed }: { server: PlanSummaryInput; backupsUsed: number }) {
  const { t, lang } = useT();
  return (
    <div className="card card-pad space-y-3" data-testid="plan-card">
      <h3 className="flex items-center gap-2 text-lg font-semibold text-text-primary"><Boxes className="h-5 w-5 text-accent-fg" /> {t("plan.title")}</h3>
      <p className="text-sm text-text-secondary">{t("plan.sub")}</p>
      <dl className="grid gap-x-10 sm:grid-cols-2">
        {planLines(server, backupsUsed, lang).map((l) => (
          <div key={l.key} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-border-subtle py-3" data-testid={`plan-${l.key}`}>
            <dt className="text-sm text-text-secondary">{l.label}</dt>
            <dd dir="ltr" className="num text-end text-sm font-semibold text-text-primary">{l.value}</dd>
            <dd className="mt-1 basis-full text-xs leading-snug text-text-secondary">{l.hint}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
